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

/** Each node's conditions from the root: `x2 <= 1.5` where its path goes left, `x2 > 1.5` where right. */
function pathConditions(nodes: readonly TreeNode[]): string[][] {
  const paths: string[][] = nodes.map(() => []);
  nodes.forEach((node, id) => {
    if (node.feature === LEAF) return;
    const condition = (operator: string): string => `${featureName(node.feature)} ${operator} ${String(node.threshold)}`;
    paths[node.left] = [...(paths[id] ?? []), condition("<=")];
    paths[node.right] = [...(paths[id] ?? []), condition(">")];
  });
  return paths;
}

function rulesTable(tree: FittedTree): Read<CellArray> {
  const paths = pathConditions(tree.nodes);
  const leaves = tree.nodes.flatMap((node, id) => (node.feature === LEAF ? [{ node, id, rule: (paths[id] ?? []).join(AND) || ROOT_RULE }] : []));
  if (leaves.some((leaf) => leaf.rule.length > MAX_TEXT_LENGTH)) return VALUE_ERROR;
  return [RULE_HEADER, ...leaves.map(({ node, id, rule }) => [id, rule, node.samples, node.impurity, predictionOf(tree, node)])];
}

function nodesTable(tree: FittedTree): CellArray {
  const rows = tree.nodes.map((node, id): CellValue[] => {
    const split: CellValue[] = node.feature === LEAF ? ["", ""] : [featureName(node.feature), node.threshold];
    return [id, node.depth, ...split, node.left, node.right, node.samples, node.impurity, predictionOf(tree, node)];
  });
  return [NODE_HEADER, ...rows];
}

const importanceTable = (tree: FittedTree): CellArray => [
  ["feature", "importance"],
  ...featureImportances(tree.nodes, tree.features).map((importance, feature) => [featureName(feature), importance]),
];

const sized = (table: Read<CellArray>): Read<CellArray> => (Array.isArray(table) && !fitsInSheet(table.length, table[0]?.length ?? 0) ? NUM_ERROR : table);

/** TREE's spill for `part`. */
export function treeTable(tree: FittedTree, part: TreePart): Read<CellArray> {
  if (part === "nodes") return sized(nodesTable(tree));
  if (part === "importance") return sized(importanceTable(tree));
  return sized(rulesTable(tree));
}

/** One answer per point laid out as known_y: a column, or a row when known_y is a row. */
const laidOut = (values: CellValue[], byRows: boolean): CellArray => (byRows ? [values] : values.map((value) => [value]));

/** TREE.PREDICT's spill at float32 points; "proba" is #VALUE! for a regression tree. */
export function treePrediction(tree: FittedTree, points: readonly (readonly number[])[], output: TreeOutput, byRows: boolean): Read<CellArray> {
  const leaves = points.map((point) => leafOf(tree.nodes, point));
  if (output === "leaf") return sized(laidOut(leaves, byRows));
  const reached = leaves.map((leaf) => tree.nodes[leaf]).filter((node): node is TreeNode => node !== undefined);
  if (output === "predict")
    return sized(
      laidOut(
        reached.map((node) => predictionOf(tree, node)),
        byRows,
      ),
    );
  if (!tree.classes) return VALUE_ERROR;
  return sized([tree.classes, ...reached.map((node) => node.value)]);
}
