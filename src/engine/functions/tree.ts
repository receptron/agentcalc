/**
 * TREE and TREE.PREDICT: not Excel or Google Sheets functions; a CART decision tree as scikit-learn 1.10.0's
 * DecisionTreeClassifier / DecisionTreeRegressor(criterion, max_depth, min_samples_leaf, random_state=seed) grows it. The
 * data are read as LDA and KNN read them (class-data-math.ts); the tree is grown in tree-math.ts and laid out in
 * tree-table-math.ts. TREE.PREDICT refits from the same arguments, as a sheet holds no model between calls.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { classData, pointsOf, sortedCodes, type ClassData } from "./class-data-math";
import { sampleSeed } from "./sample-math";
import { cellBlock, isLeftOut, numberArg, type Read } from "./table-args";
import { isClassifying, type TreeCriterion } from "./tree-criterion-math";
import { fitTree, mostNodes, toFloat32, type TreeOptions } from "./tree-math";
import { TREE_OUTPUTS, TREE_PARTS, treePrediction, treeTable, type FittedTree } from "./tree-table-math";
import { wordArg } from "./wordArg";

const CRITERION_WORDS = ["gini", "entropy", "log_loss", "squared_error", "friedman_mse"] as const;
// scikit-learn draws a fresh seed when random_state is None; a formula takes 0, as KMEANS and MCD, to answer the same each time.
const DEFAULT_SEED = 0;
// Each node keeps a share per class, so classes × the most nodes the settings allow is what a fit may hold; past this it is #NUM!.
const MAX_TREE_VALUES = 2 ** 24;
const DEFAULT_MIN_LEAF = 1;

/** Where a call's tree arguments stand: TREE.PREDICT has new_x third, which moves the rest one place on. */
interface Places {
  depth: number;
  leaf: number;
  criterion: number;
  word: number;
  seed: number;
}
const TREE_PLACES: Places = { depth: 2, leaf: 3, criterion: 4, word: 5, seed: 6 };
const PREDICT_PLACES: Places = { depth: 3, leaf: 4, criterion: 5, word: 6, seed: 7 };
const [X_INDEX, Y_INDEX, NEW_INDEX] = [0, 1, 2];

/** friedman_mse is scikit-learn's deprecated name for squared error, which it maps to that criterion. */
const criterionOf = (word: (typeof CRITERION_WORDS)[number]): TreeCriterion => (word === "friedman_mse" ? "squared_error" : word);

/** max_depth: unlimited when left out, else a whole number from 1; else #NUM!. */
function depthArg(args: string[], context: FunctionContext, at: number): Read<number> {
  if (isLeftOut(args, at)) return Infinity;
  const depth = numberArg(args, context, at);
  if (isSpreadsheetErrorValue(depth)) return depth;
  return Number.isInteger(depth) && depth >= 1 ? depth : NUM_ERROR;
}

/** min_samples_leaf: a whole number from 1, or a share strictly between 0 and 1 of the rows (rounded up); else #NUM!. */
function minLeafArg(args: string[], context: FunctionContext, at: number, rows: number): Read<number> {
  if (isLeftOut(args, at)) return DEFAULT_MIN_LEAF;
  const leaf = numberArg(args, context, at);
  if (isSpreadsheetErrorValue(leaf)) return leaf;
  if (leaf > 0 && leaf < 1) return Math.ceil(leaf * rows);
  return Number.isInteger(leaf) && leaf >= 1 ? leaf : NUM_ERROR;
}

/** A seed as numpy takes one: a whole number from 0 to 2^32 − 1, else #NUM!. */
function seedArg(args: string[], context: FunctionContext, at: number): Read<number> {
  if (isLeftOut(args, at)) return DEFAULT_SEED;
  const seed = numberArg(args, context, at);
  if (isSpreadsheetErrorValue(seed)) return seed;
  return Number.isInteger(seed) ? sampleSeed(seed) : NUM_ERROR;
}

/** Rows rounded to float32 as scikit-learn casts X; #NUM! for a value past float32's range. */
function float32Rows(rows: readonly (readonly number[])[]): Read<number[][]> {
  const rounded = rows.map((row) => row.map(toFloat32));
  return rounded.every((row) => row.every(Number.isFinite)) ? rounded : NUM_ERROR;
}

/** The fitting settings other than the data's: criterion, max_depth, min_leaf and seed. */
function optionsArg(args: string[], context: FunctionContext, places: Places, rows: number): Read<TreeOptions> {
  const word = wordArg(args, context, places.criterion, CRITERION_WORDS, "gini");
  if (isSpreadsheetErrorValue(word)) return word;
  const maxDepth = depthArg(args, context, places.depth);
  if (isSpreadsheetErrorValue(maxDepth)) return maxDepth;
  const minLeaf = minLeafArg(args, context, places.leaf, rows);
  if (isSpreadsheetErrorValue(minLeaf)) return minLeaf;
  const seed = seedArg(args, context, places.seed);
  return isSpreadsheetErrorValue(seed) ? seed : { criterion: criterionOf(word), maxDepth, minLeaf, seed };
}

/** y coded for the criterion: class indices in SORT's order, or the numbers themselves (text there is #VALUE!). */
function targetsOf(data: ClassData, criterion: TreeCriterion): Read<{ y: number[]; classes: FittedTree["classes"] }> {
  if (isClassifying(criterion)) {
    const coded = sortedCodes(data.labels);
    return { y: coded.codes, classes: coded.classes };
  }
  const y = data.labels.filter((label): label is number => typeof label === "number");
  return y.length === data.labels.length ? { y, classes: null } : VALUE_ERROR;
}

const isFinitelyFitted = (tree: FittedTree): boolean => tree.nodes.every((node) => Number.isFinite(node.impurity) && node.value.every(Number.isFinite));

/** The data read and the tree fitted: #NUM! for no complete row, a value past float32, a sum past a double, too many class shares to hold or too much work. */
function fittedTree(args: string[], context: FunctionContext, places: Places): Read<{ tree: FittedTree; data: ClassData }> {
  const data = classData(cellBlock(args, context, Y_INDEX), cellBlock(args, context, X_INDEX));
  if (isSpreadsheetErrorValue(data)) return data;
  if (data.rows.length === 0) return NUM_ERROR;
  const options = optionsArg(args, context, places, data.rows.length);
  if (isSpreadsheetErrorValue(options)) return options;
  const [x, targets] = [float32Rows(data.rows), targetsOf(data, options.criterion)];
  if (isSpreadsheetErrorValue(x)) return x;
  if (isSpreadsheetErrorValue(targets)) return targets;
  const width = targets.classes ? targets.classes.length : 1;
  if (width * mostNodes(x.length, options) > MAX_TREE_VALUES) return NUM_ERROR;
  const nodes = fitTree({ x, y: targets.y, width }, options);
  if (!nodes) return NUM_ERROR;
  const tree: FittedTree = { nodes, classes: targets.classes, features: x[0]?.length ?? 0 };
  return isFinitelyFitted(tree) ? { tree, data } : NUM_ERROR;
}

// TREE(known_x, known_y, [max_depth], [min_leaf], [criterion], [part], [seed])
const treeHandler: FunctionHandler = (args, context) => {
  const part = wordArg(args, context, TREE_PLACES.word, TREE_PARTS, "rules");
  if (isSpreadsheetErrorValue(part)) return part;
  const fitted = fittedTree(args, context, TREE_PLACES);
  return isSpreadsheetErrorValue(fitted) ? fitted : treeTable(fitted.tree, part);
};

/** The points to predict at, float32: new_x read as LDA reads it, or the training rows when left out. */
function pointsArg(args: string[], context: FunctionContext, data: ClassData): Read<number[][]> {
  if (isLeftOut(args, NEW_INDEX)) return float32Rows(data.rows);
  const points = pointsOf(cellBlock(args, context, NEW_INDEX), data.rows[0]?.length ?? 0, data.byRows);
  return isSpreadsheetErrorValue(points) ? points : float32Rows(points);
}

// TREE.PREDICT(known_x, known_y, [new_x], [max_depth], [min_leaf], [criterion], [output], [seed])
const predictHandler: FunctionHandler = (args, context) => {
  const output = wordArg(args, context, PREDICT_PLACES.word, TREE_OUTPUTS, "predict");
  if (isSpreadsheetErrorValue(output)) return output;
  const fitted = fittedTree(args, context, PREDICT_PLACES);
  if (isSpreadsheetErrorValue(fitted)) return fitted;
  const points = pointsArg(args, context, fitted.data);
  return isSpreadsheetErrorValue(points) ? points : treePrediction(fitted.tree, points, output, fitted.data.byRows);
};

const READING =
  "known_x a column per variable (a row per variable when known_y is a row), known_y a label or value per row; a row with a blank cell is left out";
const SETTINGS =
  'max_depth unlimited when left out, else a whole number from 1; min_leaf (min_samples_leaf) a whole number from 1 (the default) or a share between 0 and 1 of the rows; criterion "gini" (the default), "entropy" or "log_loss" for classification, "squared_error" or "friedman_mse" for regression; seed (random_state) a whole number from 0 to 2^32 − 1, 0 when left out';

[
  {
    name: "TREE",
    handler: treeHandler,
    minArgs: 2,
    maxArgs: 7,
    description: `Decision tree (CART) as scikit-learn's DecisionTreeClassifier / DecisionTreeRegressor: ${READING}; ${SETTINGS}; part "rules" (the default) spills each leaf's path, rows, impurity and prediction, "nodes" every node as scikit-learn's tree_ holds it, "importance" the feature importances; features are x1, x2, … (not an Excel function)`,
    examples: ["TREE(B2:D150, E2:E150)", 'TREE(B2:D150, E2:E150, 3, 5, "entropy", "nodes")', 'TREE(B2:C100, D2:D100, , , "squared_error")'],
  },
  {
    name: "TREE.PREDICT",
    handler: predictHandler,
    minArgs: 2,
    maxArgs: 8,
    description: `Predicts with a decision tree fitted as TREE fits it: ${READING}; new_x a row per point (a column per point when known_y is a row), the known x when left out; ${SETTINGS}; output "predict" (the default) each point's class or value, "proba" a header row of the classes then each point's probabilities (classification only), "leaf" the node each point reaches (not an Excel function)`,
    examples: ["TREE.PREDICT(B2:D150, E2:E150, B151:D160)", 'TREE.PREDICT(B2:D150, E2:E150, B151:D160, 3, , , "proba")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
