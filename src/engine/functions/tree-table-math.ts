/**
 * TREE's and TREE.PREDICT's spills from a fitted tree: the rules (one per leaf, its path written out), the nodes as
 * scikit-learn's tree_ arrays hold them, the feature importances, and at new points the prediction, the class
 * probabilities or the leaf reached. Features are named x1, x2, … in known_x's order; a threshold is written as the
 * double scikit-learn stores, the midpoint of two float32 values, so a rule reads as the tree decides. Pure.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { MAX_TEXT_LENGTH } from "../textLengthCap";
import type { CellArray, CellValue } from "../types";
import { firstLargest } from "./class-scores-math";
import type { Label } from "./metric-pairs-math";
import type { Read } from "./table-args";
import { LEAF, leafOf, featureImportances, type TreeNode } from "./tree-math";

export const TREE_PARTS = ["rules", "nodes", "importance"] as const;
export type TreePart = (typeof TREE_PARTS)[number];
export const TREE_OUTPUTS = ["predict", "proba", "leaf"] as const;
export type TreeOutput = (typeof TREE_OUTPUTS)[number];

/** A fitted tree with what its predictions are named by: the classes (classification) or null (regression). */
export interface FittedTree {
  nodes: TreeNode[];
  classes: Label[] | null;
  features: number;
}

const RULE_HEADER = ["leaf", "rule", "samples", "impurity", "prediction"];
const NODE_HEADER = ["node", "depth", "feature", "threshold", "left", "right", "samples", "impurity", "prediction"];
const ROOT_RULE = "TRUE";
const AND = " AND ";

const featureName = (feature: number): string => `x${feature + 1}`;

/** A node's prediction: the first class of largest share, or the mean. */
const predictionOf = (tree: FittedTree, node: TreeNode): CellValue =>
  tree.classes ? (tree.classes[firstLargest(node.value)] ?? NUM_ERROR) : (node.value[0] ?? NUM_ERROR);

/** The condition that leads into each node from its parent: `x2 <= 1.5` for a left child, `x2 > 1.5` for a right. */
function incomingConditions(nodes: readonly TreeNode[]): string[] {
  const conditions: string[] = nodes.map(() => ROOT_RULE);
  nodes.forEach((node) => {
    if (node.feature === LEAF) return;
    const condition = (operator: string): string => `${featureName(node.feature)} ${operator} ${String(node.threshold)}`;
    conditions[node.left] = condition("<=");
    conditions[node.right] = condition(">");
  });
  return conditions;
}

/** A rule row per leaf, walking the nodes in their (preorder) order with one path, or null once a path passes a cell's length. */
function ruleRows(tree: FittedTree): CellValue[][] | null {
  const incoming = incomingConditions(tree.nodes);
  const path: string[] = [];
  const lengths = [0];
  const rows: CellValue[][] = [];
  const tooLong = tree.nodes.some((node, id) => {
    path.length = Math.max(node.depth - 1, 0);
    lengths.length = Math.max(node.depth, 1);
    if (node.depth > 0) {
      const condition = incoming[id] ?? ROOT_RULE;
      path.push(condition);
      lengths.push((lengths[node.depth - 1] ?? 0) + condition.length + (node.depth > 1 ? AND.length : 0));
    }
    if ((lengths[node.depth] ?? 0) > MAX_TEXT_LENGTH) return true;
    if (node.feature === LEAF) rows.push([id, path.join(AND) || ROOT_RULE, node.samples, node.impurity, predictionOf(tree, node)]);
    return false;
  });
  return tooLong ? null : rows;
}

function rulesTable(tree: FittedTree): Read<CellArray> {
  const leafCount = tree.nodes.filter((node) => node.feature === LEAF).length;
  if (!fitsInSheet(leafCount + 1, RULE_HEADER.length)) return NUM_ERROR;
  const rows = ruleRows(tree);
  return rows ? [RULE_HEADER, ...rows] : VALUE_ERROR;
}

function nodesTable(tree: FittedTree): Read<CellArray> {
  if (!fitsInSheet(tree.nodes.length + 1, NODE_HEADER.length)) return NUM_ERROR;
  const rows = tree.nodes.map((node, id): CellValue[] => {
    const split: CellValue[] = node.feature === LEAF ? ["", ""] : [featureName(node.feature), node.threshold];
    return [id, node.depth, ...split, node.left, node.right, node.samples, node.impurity, predictionOf(tree, node)];
  });
  return [NODE_HEADER, ...rows];
}

const IMPORTANCE_HEADER = ["feature", "importance"];

function importanceTable(tree: FittedTree): Read<CellArray> {
  if (!fitsInSheet(tree.features + 1, IMPORTANCE_HEADER.length)) return NUM_ERROR;
  return [IMPORTANCE_HEADER, ...featureImportances(tree.nodes, tree.features).map((importance, feature) => [featureName(feature), importance])];
}

/** TREE's spill for `part`. */
export function treeTable(tree: FittedTree, part: TreePart): Read<CellArray> {
  if (part === "nodes") return nodesTable(tree);
  if (part === "importance") return importanceTable(tree);
  return rulesTable(tree);
}

/** One answer per point laid out as known_y: a column, or a row when known_y is a row. */
const laidOut = (values: CellValue[], byRows: boolean): CellArray => (byRows ? [values] : values.map((value) => [value]));

/** Each leaf's prediction, found once per leaf reached: a share scan per point would cost points × classes. */
function leafPredictions(tree: FittedTree, leaves: readonly number[]): CellValue[] {
  const byLeaf = new Map<number, CellValue>();
  return leaves.map((leaf) => {
    const known = byLeaf.get(leaf);
    if (known !== undefined) return known;
    const node = tree.nodes[leaf];
    const prediction = node ? predictionOf(tree, node) : NUM_ERROR;
    byLeaf.set(leaf, prediction);
    return prediction;
  });
}

/** The spill's rows and columns, known from the points before the tree is walked. */
function predictionShape(tree: FittedTree, count: number, output: TreeOutput, byRows: boolean): [number, number] {
  if (output === "proba") return [count + 1, tree.classes?.length ?? 0];
  return byRows ? [1, count] : [count, 1];
}

/** Each point walks from the root to its leaf, so the points times the deepest leaf bound the walk: past this it is #NUM!. */
export const MAX_WALK_STEPS = 2 ** 26;

const deepest = (nodes: readonly TreeNode[]): number => nodes.reduce((most, node) => Math.max(most, node.depth), 0);

/** TREE.PREDICT's spill at float32 points; "proba" is #VALUE! for a regression tree, and a spill past the sheet or a walk past `walkLimit` #NUM!. */
export function treePrediction(
  tree: FittedTree,
  points: readonly (readonly number[])[],
  output: TreeOutput,
  byRows: boolean,
  walkLimit = MAX_WALK_STEPS,
): Read<CellArray> {
  if (output === "proba" && !tree.classes) return VALUE_ERROR;
  if (!fitsInSheet(...predictionShape(tree, points.length, output, byRows))) return NUM_ERROR;
  if (points.length * deepest(tree.nodes) > walkLimit) return NUM_ERROR;
  const leaves = points.map((point) => leafOf(tree.nodes, point));
  if (output === "leaf") return laidOut(leaves, byRows);
  if (output === "predict" || !tree.classes) return laidOut(leafPredictions(tree, leaves), byRows);
  const reached = leaves.map((leaf) => tree.nodes[leaf]).filter((node): node is TreeNode => node !== undefined);
  return [tree.classes, ...reached.map((node) => node.value)];
}
