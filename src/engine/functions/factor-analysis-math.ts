/**
 * FACTOR.ANALYSIS's fit: principal-axis factoring of a correlation matrix as statsmodels'
 * Factor(method="pa", smc=True) runs it. The communalities start at the squared multiple correlations;
 * each step puts them on the diagonal, takes the leading eigenvectors scaled by the square roots of their
 * eigenvalues as the loadings, and the loadings' row sums of squares as the next communalities, until they
 * move less than statsmodels' tolerance.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { symmetricEigen } from "./eigen-math";
import { dot, euclidean } from "./linear-algebra-math";
import { inverse, type Matrix } from "./matrix-math";
import { matrixRank } from "./matrix-norm-math";

// statsmodels' default tolerance on the Euclidean change of the communalities.
const COMMUNALITY_TOLERANCE = 1e-8;
// Principal-axis steps converge linearly; this bounds the work of one that never settles.
const MAX_ITERATIONS = 1000;

export interface FactorFit {
  /** variables × factors, unrotated. */
  loadings: Matrix;
  communalities: number[];
}

/** 1 − 1 / the diagonal of R⁻¹: each variable's squared multiple correlation with the others. */
function squaredMultipleCorrelations(correlation: Matrix): number[] | SpreadsheetError {
  const inverted = inverse(correlation);
  if (isSpreadsheetErrorValue(inverted)) return inverted;
  return inverted.map((row, index) => 1 - 1 / (row[index] ?? 0));
}

/** R with `communalities` on its diagonal. */
const reduced = (correlation: Matrix, communalities: readonly number[]): Matrix =>
  correlation.map((row, r) => row.map((value, c) => (r === c ? (communalities[r] ?? 0) : value)));

/** One principal-axis step: the leading `count` eigenvectors of the reduced matrix, each times the root of its
 *  eigenvalue; #NUM! when fewer than `count` eigenvalues are positive. */
function principalAxisStep(correlation: Matrix, communalities: readonly number[], count: number): FactorFit | SpreadsheetError {
  const eigen = symmetricEigen(reduced(correlation, communalities));
  if (isSpreadsheetErrorValue(eigen)) return eigen;
  const leading = eigen.values
    .map((value, index) => ({ value, index }))
    .toReversed()
    .slice(0, count);
  if (leading.some(({ value }) => !(value > 0))) return NUM_ERROR;
  const loadings = eigen.vectors.map((row) => leading.map(({ value, index }) => (row[index] ?? 0) * Math.sqrt(value)));
  return { loadings, communalities: loadings.map((row) => dot(row, row)) };
}

const changeOf = (next: readonly number[], last: readonly number[]): number => euclidean(next.map((value, index) => value - (last[index] ?? 0)));

/** Principal-axis steps from `start` until the communalities settle; #NUM! when they have not within the bound. */
function iterate(correlation: Matrix, start: number[], count: number): FactorFit | SpreadsheetError {
  const state: { fit: FactorFit | SpreadsheetError; settled: boolean } = { fit: { loadings: [], communalities: start }, settled: false };
  Array.from({ length: MAX_ITERATIONS }).some(() => {
    if (isSpreadsheetErrorValue(state.fit)) return true;
    const last = state.fit.communalities;
    state.fit = principalAxisStep(correlation, last, count);
    state.settled = !isSpreadsheetErrorValue(state.fit) && changeOf(state.fit.communalities, last) < COMMUNALITY_TOLERANCE;
    return state.settled;
  });
  if (isSpreadsheetErrorValue(state.fit)) return state.fit;
  return state.settled ? state.fit : NUM_ERROR;
}

/** The principal-axis fit of `count` factors; #NUM! for a count below 1 or past R's rank, or a singular R. */
export function principalAxisFactoring(correlation: Matrix, count: number): FactorFit | SpreadsheetError {
  const rank = matrixRank(correlation);
  if (isSpreadsheetErrorValue(rank)) return rank;
  if (count < 1 || count > rank) return NUM_ERROR;
  const start = squaredMultipleCorrelations(correlation);
  return isSpreadsheetErrorValue(start) ? start : iterate(correlation, start, count);
}
