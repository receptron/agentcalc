/**
 * A CART decision tree grown as scikit-learn 1.10.0's DecisionTreeClassifier / DecisionTreeRegressor grow one with their
 * defaults (best splitter, every feature, min_samples_split 2, no pruning): DepthFirstTreeBuilder's stack, the left child
 * first, nodes numbered in the order they are made. X is held as float32, as scikit-learn casts it, and a row goes left
 * where its float32 value is at most the node's threshold. Translated from scikit-learn (BSD-3-Clause). Pure.
 */

import { mersenneTwister, boundedIndex } from "./mt19937";
import { numpySum } from "./numpy-sum";
import { initCriterion, nodeImpurity, nodeValue, type CriterionState, type TreeCriterion } from "./tree-criterion-math";
import { hasWork, nodeSplit, type Split, type SplitterState } from "./tree-split-math";

/** The largest value numpy's `randint(0, RAND_R_MAX)` can draw for the splitter's seed. */
const RAND_SEED_MAX = 2 ** 31 - 2;
/** scikit-learn's EPSILON, the double's machine epsilon. */
const EPSILON = Number.EPSILON;
/** Each threshold tried reads every class's count, as scikit-learn's does, so many classes over many rows is quadratic: past this a fit gives up. */
export const MAX_SPLIT_WORK = 2 ** 26;
/** Each node sorts its rows once per feature drawn, so a deep tree over repeated values sorts its rows many times: past this a fit gives up. */
export const MAX_SORTED_ROWS = 2 ** 25;
/** Entropy takes a correctly rounded log per distinct share, each far dearer than a read, and a Map holds at most 2^24: past this a fit gives up. */
export const MAX_TREE_LOGS = 2 ** 20;

/** How much a fit may spend: class counts read at thresholds, rows sorted, and distinct logs taken. */
export interface WorkLimits {
  thresholds: number;
  sorted: number;
  logs: number;
}

export const TREE_WORK: WorkLimits = { thresholds: MAX_SPLIT_WORK, sorted: MAX_SORTED_ROWS, logs: MAX_TREE_LOGS };
export const LEAF = -1;

export interface TreeNode {
  depth: number;
  left: number;
  right: number;
  /** The feature split on, or LEAF. */
  feature: number;
  threshold: number;
  samples: number;
  impurity: number;
  /** Each class's share of the node's rows, or the mean of their y. */
  value: number[];
}

export interface TreeOptions {
  criterion: TreeCriterion;
  maxDepth: number;
  minLeaf: number;
  seed: number;
}

/** The training rows: x already rounded to float32, y a class index (classification) or a value. */
export interface TreeData {
  x: readonly (readonly number[])[];
  y: readonly number[];
  /** The number of classes, or 1 for regression. */
  width: number;
}

interface StackRecord {
  start: number;
  end: number;
  depth: number;
  parent: number;
  isLeft: boolean;
  impurity: number;
  constants: number;
}

/** scikit-learn's X dtype: a double rounded to float32. */
export const toFloat32 = (value: number): number => Math.fround(value);

function criterionFor(data: TreeData, criterion: TreeCriterion, logRoom: number): CriterionState {
  const rows = data.y.length;
  const samples = Array.from({ length: rows }, (_, row) => row);
  const sums = { total: [], left: [], right: [], squaresTotal: 0 };
  const counts = { start: 0, end: rows, pos: 0, countNode: 0, countLeft: 0, countRight: 0 };
  const logs = { logs: new Map<number, number>(), logRoom, logsSpent: false };
  return { criterion, y: data.y, width: data.width, samples, rows, ...sums, ...counts, ...logs };
}

export function splitterFor(data: TreeData, options: TreeOptions, limits: WorkLimits): SplitterState {
  const features = data.x[0]?.length ?? 0;
  return {
    x: data.x,
    criterion: criterionFor(data, options.criterion, limits.logs),
    features: Array.from({ length: features }, (_, at) => at),
    constants: new Array<number>(features).fill(0),
    values: new Array<number>(data.y.length).fill(0),
    minLeaf: options.minLeaf,
    random: { state: boundedIndex(mersenneTwister(options.seed), RAND_SEED_MAX) },
    work: { left: limits.thresholds, sortable: limits.sorted },
  };
}

/** Whether a node is a leaf before any split is tried: too deep, too few rows, or pure. */
const leafBeforeSplit = (record: StackRecord, impurity: number, options: TreeOptions): boolean => {
  const rows = record.end - record.start;
  return record.depth >= options.maxDepth || rows < Math.max(2, 2 * options.minLeaf) || impurity <= EPSILON;
};

function addNode(nodes: TreeNode[], record: StackRecord, split: Split | null, state: CriterionState): number {
  const id = nodes.length;
  const impurity = record.impurity;
  const shape = split ? { feature: split.feature, threshold: split.threshold } : { feature: LEAF, threshold: Number.NaN };
  nodes.push({ depth: record.depth, left: LEAF, right: LEAF, ...shape, samples: record.end - record.start, impurity, value: nodeValue(state) });
  const parent = nodes[record.parent];
  if (parent) parent[record.isLeft ? "left" : "right"] = id;
  return id;
}

/** One node from the stack: its split if it has one, and its children pushed right first so the left is made next. */
function growNode(splitter: SplitterState, record: StackRecord, nodes: TreeNode[], options: TreeOptions): StackRecord[] {
  initCriterion(splitter.criterion, record.start, record.end);
  const impurity = nodes.length === 0 ? nodeImpurity(splitter.criterion) : record.impurity;
  const here = { ...record, impurity };
  const tried = leafBeforeSplit(here, impurity, options) ? null : nodeSplit(splitter, here, impurity, record.constants);
  const split = tried?.split && tried.split.improvement + EPSILON >= 0 ? tried.split : null;
  const id = addNode(nodes, here, split, splitter.criterion);
  if (!split) return [];
  const child = { depth: record.depth + 1, parent: id, constants: tried?.constants ?? record.constants };
  return [
    { ...child, start: record.start, end: split.pos, isLeft: true, impurity: split.impurityLeft },
    { ...child, start: split.pos, end: record.end, isLeft: false, impurity: split.impurityRight },
  ];
}

/** The fitted tree's nodes in scikit-learn's order, or null once it would spend more than `limits` allow. */
export function fitTree(data: TreeData, options: TreeOptions, limits = TREE_WORK): TreeNode[] | null {
  const splitter = splitterFor(data, options, limits);
  const nodes: TreeNode[] = [];
  const stack: StackRecord[] = [{ start: 0, end: data.y.length, depth: 0, parent: LEAF, isLeft: false, impurity: Infinity, constants: 0 }];
  while (stack.length > 0 && hasWork(splitter)) {
    const record = stack.pop();
    const [left, right] = record ? growNode(splitter, record, nodes, options) : [];
    if (left && right) stack.push(right, left);
  }
  return hasWork(splitter) ? nodes : null;
}

/** The most nodes a fit can make: every leaf holds min_leaf rows (or is the root) and none lies deeper than max_depth. */
export function mostNodes(rows: number, options: TreeOptions): number {
  const leaves = Math.min(Math.max(1, Math.floor(rows / options.minLeaf)), 2 ** options.maxDepth);
  return 2 * leaves - 1;
}

/** The leaf a float32 point reaches: scikit-learn's `apply`. */
export function leafOf(nodes: readonly TreeNode[], point: readonly number[]): number {
  const at = { node: 0 };
  const isBranch = (node: TreeNode | undefined): node is TreeNode => node !== undefined && node.feature !== LEAF;
  while (isBranch(nodes[at.node])) {
    const node = nodes[at.node];
    if (!isBranch(node)) break;
    at.node = (point[node.feature] ?? 0) <= node.threshold ? node.left : node.right;
  }
  return at.node;
}

/** scikit-learn's normalised impurity-based feature_importances_. */
export function featureImportances(nodes: readonly TreeNode[], features: number): number[] {
  const raw = new Array<number>(features).fill(0);
  nodes.forEach((node) => {
    const [left, right] = [nodes[node.left], nodes[node.right]];
    if (node.feature === LEAF || !left || !right) return;
    raw[node.feature] = (raw[node.feature] ?? 0) + (node.samples * node.impurity - left.samples * left.impurity - right.samples * right.impurity);
  });
  const scaled = raw.map((each) => each / (nodes[0]?.samples ?? 1));
  const total = numpySum(scaled);
  return total > 0 ? scaled.map((each) => each / total) : scaled;
}
