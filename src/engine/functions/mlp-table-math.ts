/**
 * MLP's arguments and spills: hidden_layer_sizes and the starting weights read from cells, the outcome coded as
 * scikit-learn's LabelBinarizer codes it, the work a fit may take bounded before it starts, and the fitted network laid
 * out by part or by prediction. Pure.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { firstLargest } from "./class-scores-math";
import { sortedCodes, type ClassData } from "./class-data-math";
import { firstErrorCell } from "./completeRows";
import type { Matrix } from "./matrix-math";
import type { Label } from "./metric-pairs-math";
import { MAX_ITERATIONS, fitMlp, outputs, parameterCount, type Activation, type MlpFit, type Network } from "./mlp-math";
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

/** A one-row or one-column block's cells, or null for any other shape. */
function lineOf(grid: CellArray): CellValue[] | null {
  if (grid.length === 1) return grid[0] ?? [];
  return grid.every((row) => row.length === 1) ? grid.map((row) => row[0] ?? "") : null;
}

/** hidden_layer_sizes: a whole number from 1 to MAX_UNITS per layer, at most MAX_LAYERS layers, as one row or column. */
export function hiddenSizes(grid: CellArray): Read<number[]> {
  const failed = firstErrorCell(grid);
  if (failed) return failed;
  const line = lineOf(grid);
  if (!line || line.length === 0 || !line.every((cell) => typeof cell === "number")) return VALUE_ERROR;
  const sizes = line.filter((cell): cell is number => typeof cell === "number");
  const isSize = (size: number): boolean => Number.isInteger(size) && size >= 1 && size <= MAX_UNITS;
  return sizes.length <= MAX_LAYERS && sizes.every(isSize) ? sizes : NUM_ERROR;
}

/** The starting weights in _pack's order, one row or column of exactly `count` numbers; else #VALUE!. */
export function startingWeights(grid: CellArray, count: number): Read<number[]> {
  const failed = firstErrorCell(grid);
  if (failed) return failed;
  const line = lineOf(grid);
  if (!line || line.length !== count) return VALUE_ERROR;
  const weights = line.filter((cell): cell is number => typeof cell === "number");
  return weights.length === count ? weights : VALUE_ERROR;
}

/** LabelBinarizer's coding: the second class as 1 when there are two, one column per class past that; #NUM! for one class. */
function classTargets(labels: readonly Label[]): Read<Targets> {
  const { codes, classes } = sortedCodes(labels);
  if (classes.length < 2) return NUM_ERROR;
  const y = classes.length === 2 ? codes.map((code) => [code]) : codes.map((code) => classes.map((_, k) => (k === code ? 1 : 0)));
  return { y, classes };
}

/** The outcome coded for the task: classes, or the values themselves (text there is #VALUE!). */
export function targetsOf(data: ClassData, task: MlpTask): Read<Targets> {
  if (task === "classification") return classTargets(data.labels);
  const values = data.labels.filter((label): label is number => typeof label === "number");
  return values.length === data.labels.length ? { y: values.map((value) => [value]), classes: null } : VALUE_ERROR;
}

/** The network's widths and activations for this data and task. */
export function networkOf(width: number, hidden: readonly number[], targets: Targets, activation: Activation): Network {
  const outputCount = targets.y[0]?.length ?? 1;
  const output = targets.classes === null ? "identity" : outputCount === 1 ? "logistic" : "softmax";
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
export function trained(x: Matrix, targets: Targets, network: Network, start: number[]): Read<MlpFit> {
  const fit = fitMlp(x, targets.y, network, start);
  return Number.isFinite(fit.loss) && fit.weights.every(Number.isFinite) ? fit : NUM_ERROR;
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
  const out = outputs(points, network, fit.weights);
  if (output === "proba" && classes !== null) {
    return fitsInSheet(points.length + 1, classes.length) ? [classes, ...out.map((row) => probabilities(row, classes))] : NUM_ERROR;
  }
  const predictions = out.map((row) => predictionOf(row, classes));
  if (!fitsInSheet(byRows ? 1 : points.length, byRows ? points.length : 1)) return NUM_ERROR;
  return byRows ? [predictions] : predictions.map((value) => [value]);
}
