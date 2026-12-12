/**
 * ELASTICNET.PATH and ELASTICNET.CV: scikit-learn's enet_path over its own grid of penalties, and ElasticNetCV
 * choosing among them by k-fold cross-validation. The grid runs from the least alpha at which every coefficient
 * is 0, max|Zᵀy| / (n·ρ), down by a factor of 1000 on a log scale. Each fit along it starts from the one
 * before (scikit-learn's warm start). The folds are KFold(shuffle=True)'s: numpy's RandomState(seed)
 * permutation of the rows (the one SAMPLE draws), cut into k runs, the first n mod k one row longer.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { RegressionData } from "./linest-math";
import { atDataScale, centred, type Centred, type PenaltyFit } from "./penalized-regression-math";
import { elasticNetWeights, predictions } from "./penalized-table-math";
import { dot } from "./projection";
import { sampledRows } from "./sample-math";

// scikit-learn's eps: the grid's least alpha over its largest.
const GRID_SPAN = 1e-3;
// numpy's float64 resolution, the grid scikit-learn gives y that never varies.
const RESOLUTION = 1e-15;

/** The n_alphas penalties of scikit-learn's grid, largest first. */
export function alphaGrid(data: Centred, l1Ratio: number, count: number): number[] {
  const rows = data.ys.length;
  const largest = data.columns.reduce((most, column) => Math.max(most, Math.abs(dot(column, data.ys))), 0) / (rows * l1Ratio);
  if (largest <= RESOLUTION) return Array.from({ length: count }, () => RESOLUTION);
  const top = Math.log10(largest);
  const step = count === 1 ? 0 : Math.log10(GRID_SPAN) / (count - 1);
  return Array.from({ length: count }, (_, index) => 10 ** (top + step * index));
}

/** The fit at each alpha, each descent starting from the one before; #NUM! if one does not settle. */
export function pathFits(data: Centred, l1Ratio: number, alphas: readonly number[]): PenaltyFit[] | SpreadsheetError {
  const fits: PenaltyFit[] = [];
  const state = { start: data.columns.map(() => 0), failed: false };
  alphas.some((alpha) => {
    const weights = elasticNetWeights(data, alpha, l1Ratio, state.start);
    if (isSpreadsheetErrorValue(weights)) return (state.failed = true);
    fits.push(atDataScale(weights, data));
    state.start = weights;
    return false;
  });
  return state.failed ? NUM_ERROR : fits;
}

/** The path's table: a header row, then per alpha the alpha, the constant and each coefficient. */
export function pathTable(alphas: readonly number[], fits: readonly PenaltyFit[], names: readonly CellValue[]): CellValue[][] {
  return [["alpha", "const", ...names], ...fits.map((fit, index): CellValue[] => [alphas[index] ?? 0, fit.intercept, ...fit.coefficients])];
}

/** The rows of each fold, in KFold's order over SAMPLE's permutation. */
export function foldsOf(rows: number, folds: number, seed: number): number[][] {
  const order = sampledRows(rows, rows, false, seed);
  const [base, longer] = [Math.floor(rows / folds), rows % folds];
  const starts = Array.from({ length: folds + 1 }, (_, fold) => fold * base + Math.min(fold, longer));
  return starts.slice(0, -1).map((start, fold) => order.slice(start, starts[fold + 1]));
}

const subset = ({ ys, columns, byRows }: RegressionData, rows: readonly number[]): RegressionData => ({
  ys: rows.map((row) => ys[row] ?? 0),
  columns: columns.map((column) => rows.map((row) => column[row] ?? 0)),
  byRows,
});

/** One fold's mean squared test error at each alpha, the path fitted on the other folds. */
function foldErrors(data: RegressionData, test: readonly number[], l1Ratio: number, alphas: readonly number[]): number[] | SpreadsheetError {
  const held = new Set(test);
  const training = subset(
    data,
    data.ys.map((_, row) => row).filter((row) => !held.has(row)),
  );
  const fits = pathFits(centred(training, false), l1Ratio, alphas);
  if (isSpreadsheetErrorValue(fits)) return fits;
  const tested = subset(data, test);
  return fits.map((fit) => {
    const fitted = predictions(fit, tested.columns, tested.ys.length);
    return tested.ys.reduce((sum, y, row) => sum + (y - (fitted[row] ?? 0)) ** 2, 0) / tested.ys.length;
  });
}

export interface CrossValidation {
  data: RegressionData;
  l1Ratio: number;
  folds: number;
  seed: number;
  count: number;
}

/** The alpha of least mean squared error over the folds, the first of those tying, as ElasticNetCV picks it. */
export function crossValidatedAlpha({ data, l1Ratio, folds, seed, count }: CrossValidation): number | SpreadsheetError {
  const alphas = alphaGrid(centred(data, false), l1Ratio, count);
  const errors = foldsOf(data.ys.length, folds, seed).map((test) => foldErrors(data, test, l1Ratio, alphas));
  const failed = errors.find(isSpreadsheetErrorValue);
  if (failed) return failed;
  const means = alphas.map((_, index) => errors.reduce((sum, fold) => sum + (isSpreadsheetErrorValue(fold) ? 0 : (fold[index] ?? 0)), 0) / folds);
  const best = means.reduce((chosen, mean, index) => (mean < (means[chosen] ?? Number.POSITIVE_INFINITY) ? index : chosen), 0);
  return alphas[best] ?? NUM_ERROR;
}
