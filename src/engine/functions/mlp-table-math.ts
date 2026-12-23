/**
 * MLP's arguments and spills: hidden_layer_sizes and the starting weights read from cells, the outcome coded as
 * scikit-learn's LabelBinarizer codes it, the work a fit may take bounded before it starts, and the fitted network laid
 * out by part or by prediction. Pure.
 */

import { fitsInSheet } from "../cellArray";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { blockFirstError, type CellBlock } from "./cellBlock";
import { firstLargest } from "./class-scores-math";
import { sortedCodes, type ClassData } from "./class-data-math";
import type { Matrix } from "./matrix-math";
import type { Label } from "./metric-pairs-math";
import { MAX_ITERATIONS, decodedOutputs, fitMlp, parameterCount, type Activation, type MlpFit, type Network } from "./mlp-math";
import { oversizedLineOf } from "./oversizedBlock";
import type { Read } from "./table-args";

export const MLP_TASKS = ["classification", "regression"] as const;
export type MlpTask = (typeof MLP_TASKS)[number];
export const MLP_PARTS = ["weights", "loss", "n_iter", "converged"] as const;
export type MlpPart = (typeof MLP_PARTS)[number];
export const MLP_OUTPUTS = ["predict", "proba"] as const;
export type MlpOutput = (typeof MLP_OUTPUTS)[number];

export const MAX_LAYERS = 8;
export const MAX_UNITS = 256;
export const MAX_WEIGHTS = 2 ** 14;
// Weighted units a call may spend: each evaluation passes every row through every weight, a few times over.
export const MAX_WORK = 2 ** 28;
// L-BFGS-B's maxls and its memory: an iteration evaluates at most this many times and keeps this many pairs.
const LINE_TRIALS = 20;
const MEMORY = 10;

/** The outcome as the network is trained on it: one column for regression or two classes, one per class otherwise. */
export interface Targets {
  y: Matrix;
  classes: Label[] | null;
}

/** A one-row or one-column block's cells, or #VALUE! for any other shape. */
function lineOf(grid: CellArray): Read<CellValue[]> {
  if (grid.length === 1) return grid[0] ?? [];
  return grid.every((row) => row.length === 1) ? grid.map((row) => row[0] ?? "") : VALUE_ERROR;
}

/** A vector argument's cells: its first error cell, else its one row or column; a block too large to lay out is no
 *  vector (#VALUE!). */
function vectorOf(block: CellBlock): Read<CellValue[]> {
  return blockFirstError(block) ?? oversizedLineOf(block, lineOf);
}

/** hidden_layer_sizes: a whole number from 1 to MAX_UNITS per layer, at most MAX_LAYERS layers, as one row or column. */
export function hiddenSizes(block: CellBlock): Read<number[]> {
  const line = vectorOf(block);
  if (isSpreadsheetErrorValue(line)) return line;
  if (line.length === 0 || !line.every((cell) => typeof cell === "number")) return VALUE_ERROR;
  const sizes = line.filter((cell): cell is number => typeof cell === "number");
  const isSize = (size: number): boolean => Number.isInteger(size) && size >= 1 && size <= MAX_UNITS;
  return sizes.length <= MAX_LAYERS && sizes.every(isSize) ? sizes : NUM_ERROR;
}

/** The starting weights in _pack's order, one row or column of exactly `count` numbers; else #VALUE!. */
export function startingWeights(block: CellBlock, count: number): Read<number[]> {
  const line = vectorOf(block);
  if (isSpreadsheetErrorValue(line)) return line;
  const weights = line.filter((cell): cell is number => typeof cell === "number");
  return line.length === count && weights.length === count ? weights : VALUE_ERROR;
}

/** The outcome before it is laid out: class codes in SORT's order, or the values for regression (classes null). */
export interface Outcome {
  codes: number[];
  classes: Label[] | null;
}

/** The outcome for the task: #NUM! for one class, #VALUE! for text where regression needs numbers. */
export function outcomeOf(data: ClassData, task: MlpTask): Read<Outcome> {
  if (task === "classification") {
    const { codes, classes } = sortedCodes(data.labels);
    return classes.length < 2 ? NUM_ERROR : { codes, classes };
  }
  const values = data.labels.filter((label): label is number => typeof label === "number");
  return values.length === data.labels.length ? { codes: values, classes: null } : VALUE_ERROR;
}

/** LabelBinarizer's coding, laid out once the bounds hold: the second class as 1 for two, one column per class past
 *  that; the values themselves for regression. */
function targetsOf({ codes, classes }: Outcome): Targets {
  if (classes === null) return { y: codes.map((value) => [value]), classes };
  const y = classes.length === 2 ? codes.map((code) => [code]) : codes.map((code) => classes.map((_, k) => (k === code ? 1 : 0)));
  return { y, classes };
}

/** The network's widths and activations for this data and task: one output for regression or two classes. */
export function networkOf(width: number, hidden: readonly number[], classes: readonly Label[] | null, activation: Activation): Network {
  const outputCount = classes === null || classes.length === 2 ? 1 : classes.length;
  const output = classes === null ? "identity" : outputCount === 1 ? "logistic" : "softmax";
  return { sizes: [width, ...hidden, outputCount], hidden: activation, output };
}

/** The most a fit and a prediction can cost: every evaluation L-BFGS-B may make over every row, its memory's
 *  products each iteration, and one pass per new point. */
export function workOf(network: Network, rows: number, points: number): number {
  const weights = parameterCount(network.sizes);
  const evaluations = 1 + MAX_ITERATIONS * 2 * LINE_TRIALS;
  return evaluations * rows * weights + MAX_ITERATIONS * (MEMORY * weights + MEMORY ** 3) + points * weights;
}

/** Whether the network is small enough to fit within the bounds. */
export const isWithinBounds = (network: Network, rows: number, points: number): boolean =>
  parameterCount(network.sizes) <= MAX_WEIGHTS && workOf(network, rows, points) <= MAX_WORK;

/** The fit from `start`, or #NUM! where a weight or the loss is not finite. */
function trained(x: Matrix, targets: Targets, network: Network, start: number[]): Read<MlpFit> {
  const fit = fitMlp(x, targets.y, network, start);
  return Number.isFinite(fit.loss) && fit.weights.every(Number.isFinite) ? fit : NUM_ERROR;
}

/** The fit within the bounds: #NUM! past them before the weights are read or the outcome laid out, then the weights
 *  `readWeights` gives for the network's count, then the fit. */
export function plannedFit(rows: Matrix, outcome: Outcome, network: Network, points: number, readWeights: (count: number) => Read<number[]>): Read<MlpFit> {
  if (!isWithinBounds(network, rows.length, points)) return NUM_ERROR;
  const start = readWeights(parameterCount(network.sizes));
  if (isSpreadsheetErrorValue(start)) return start;
  return trained(rows, targetsOf(outcome), network, start);
}

/** MLP's spill for `part`: the trained weights as a column, or one value. */
export function mlpTable(fit: MlpFit, part: MlpPart): Read<CellArray> {
  if (part === "loss") return [[fit.loss]];
  if (part === "n_iter") return [[fit.iterations]];
  if (part === "converged") return [[fit.converged]];
  return fitsInSheet(fit.weights.length, 1) ? fit.weights.map((weight) => [weight]) : NUM_ERROR;
}

/** A point's prediction: the value, the second class past one half for two classes, else the likeliest class. */
function predictionOf(row: readonly number[], classes: readonly Label[] | null): CellValue {
  if (classes === null) return row[0] ?? 0;
  if (classes.length === 2) return (row[0] ?? 0) > 0.5 ? (classes[1] ?? "") : (classes[0] ?? "");
  return classes[firstLargest(row)] ?? "";
}

const probabilities = (row: readonly number[], classes: readonly Label[]): number[] => (classes.length === 2 ? [1 - (row[0] ?? 0), row[0] ?? 0] : [...row]);

/** MLP.PREDICT's spill: each point's prediction, a row of them when y was a row; or the classes then each point's
 *  probabilities. Probabilities for regression are #VALUE!. */
export function mlpPrediction(fit: MlpFit, network: Network, classes: Label[] | null, points: Matrix, output: MlpOutput, byRows: boolean): Read<CellArray> {
  if (output === "proba" && classes === null) return VALUE_ERROR;
  const proba = output === "proba" && classes !== null;
  const fits = proba ? fitsInSheet(points.length + 1, classes.length) : fitsInSheet(byRows ? 1 : points.length, byRows ? points.length : 1);
  if (!fits) return NUM_ERROR;
  const cellsOf = (row: number[]): CellValue[] => (proba ? probabilities(row, classes) : [predictionOf(row, classes)]);
  const decoded = decodedOutputs(points, network, fit.weights, (out) => (out.every((row) => row.every(Number.isFinite)) ? out.map(cellsOf) : undefined));
  if (!decoded) return NUM_ERROR;
  if (proba) return [classes, ...decoded];
  return byRows ? [decoded.map(([value]) => value ?? "")] : decoded;
}
