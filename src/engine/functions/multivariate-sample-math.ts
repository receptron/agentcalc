/**
 * What the multivariate tests and densities share: column means, the sample covariance (n − 1, as
 * numpy's cov), and a positive definite matrix's Cholesky factor used for its log-determinant and the
 * quadratic form xᵀA⁻¹x. A matrix MCHOLESKY refuses is refused here the same way, and so is one whose
 * factor only rounding keeps positive. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { symmetricEigen } from "./eigen-math";
import { cholesky } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";

type Read<T> = T | SpreadsheetError;

const LARGEST_EXPONENT = 1023;

/** A positive definite matrix through its Cholesky factor. */
export interface DefiniteMatrix {
  logDeterminant: number;
  /** xᵀA⁻¹x. */
  quadratic: (x: readonly number[]) => number;
  /** ln(xᵀA⁻¹x), finite where the form itself would overflow; −Infinity at 0. */
  logQuadratic: (x: readonly number[]) => number;
}

/** Each row less `origin`. */
export const translated = (rows: readonly (readonly number[])[], origin: readonly number[]): number[][] =>
  rows.map((row) => row.map((value, col) => value - (origin[col] ?? 0)));

/** Σ values with Neumaier's compensation, so that the order of the terms does not round the total. */
export function compensatedSum(values: readonly number[]): number {
  const { sum, carry } = values.reduce(
    (state, value) => {
      const total = state.sum + value;
      const lost = Math.abs(state.sum) >= Math.abs(value) ? state.sum - total + value : value - total + state.sum;
      return { sum: total, carry: state.carry + lost };
    },
    { sum: 0, carry: 0 },
  );
  return sum + carry;
}

/** Each column's mean, accumulated as offsets from the first row so that a constant column's mean is
 *  exactly its value (summing 0.1 three times and dividing does not give 0.1). */
export function columnMeans(rows: readonly (readonly number[])[]): number[] {
  const [first = []] = rows;
  return first.map((origin, col) => origin + compensatedSum(rows.map((row) => (row[col] ?? 0) - origin)) / rows.length);
}

/** The power of two at or below the largest magnitude among `values` (1 when all are 0): dividing by it is
 *  exact, so a statistic that does not change with the data's scale comes out the same, but its squares
 *  neither overflow nor underflow. */
export function powerOfTwoScale(values: readonly number[]): number {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return largest > 0 && Number.isFinite(largest) ? 2 ** Math.min(Math.floor(Math.log2(largest)), LARGEST_EXPONENT) : 1;
}

/** Each column divided by its own scale. */
export const rescaledColumns = (rows: readonly (readonly number[])[], scales: readonly number[]): number[][] =>
  rows.map((row) => row.map((value, col) => value / (scales[col] ?? 1)));

/** Each column's power-of-two scale over every row of every block. */
export const columnScales = (blocks: readonly (readonly (readonly number[])[])[]): number[] =>
  (blocks[0]?.[0] ?? []).map((_first, col) => powerOfTwoScale(blocks.flatMap((rows) => rows.map((row) => row[col] ?? 0))));

/** The sample covariance of the columns, divided by n − 1, worked in offsets from the first row so that a
 *  large common value does not round the spread away. */
export function sampleCovariance(rows: readonly (readonly number[])[]): Matrix {
  const offsets = translated(rows, rows[0] ?? []);
  const means = columnMeans(offsets);
  const centred = translated(offsets, means);
  return means.map((_mean, i) => means.map((_other, j) => compensatedSum(centred.map((row) => (row[i] ?? 0) * (row[j] ?? 0))) / (rows.length - 1)));
}

/** z with L·z = x, L lower triangular. */
function forwardSolve(lower: Matrix, x: readonly number[]): number[] {
  const z: number[] = [];
  lower.forEach((row, i) => {
    const before = z.reduce((total, value, j) => total + (row[j] ?? 0) * value, 0);
    z.push(((x[i] ?? 0) - before) / (row[i] ?? 1));
  });
  return z;
}

/** ln Σz², each z divided by the largest first so that the squares cannot overflow. */
function logSumOfSquares(z: readonly number[]): number {
  const largest = z.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  if (largest === 0 || !Number.isFinite(largest)) return Math.log(largest);
  return 2 * Math.log(largest) + Math.log(z.reduce((total, value) => total + (value / largest) ** 2, 0));
}

/** scipy's cut-off for a singular covariance (_eigvalsh_to_eps): 10⁶·ε of the largest eigenvalue. */
const SINGULAR_SHARE = 1e6 * Number.EPSILON;

/** Whether scipy would call the matrix singular: an eigenvalue at or below its share of the largest. */
function singular(matrix: Matrix): boolean {
  const eigen = symmetricEigen(matrix);
  if (isSpreadsheetErrorValue(eigen)) return true;
  const largest = eigen.values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return eigen.values.some((value) => value <= SINGULAR_SHARE * largest);
}

/** The matrix with each entry divided by the roots of its two diagonal entries: a covariance's correlations,
 *  so that a rank test on it does not depend on the units or offsets of the columns. */
function correlations(matrix: Matrix): Matrix {
  const roots = matrix.map((row, i) => Math.sqrt(row[i] ?? 0));
  return matrix.map((row, i) => row.map((value, j) => value / ((roots[i] ?? 1) * (roots[j] ?? 1))));
}

/** The matrix's log-determinant and quadratic form, or MCHOLESKY's refusal (#VALUE! not symmetric, #NUM! not
 *  positive definite), or #NUM! singular to scipy's tolerance: of the matrix itself, or with perColumn of its
 *  correlations, for a covariance whose columns were scaled apart. */
export function definite(matrix: Matrix, perColumn = false): Read<DefiniteMatrix> {
  const lower = cholesky(matrix);
  if (isSpreadsheetErrorValue(lower)) return lower;
  if (singular(perColumn ? correlations(matrix) : matrix)) return NUM_ERROR;
  const logDeterminant = 2 * lower.reduce((total, row, i) => total + Math.log(row[i] ?? 1), 0);
  const quadratic = (x: readonly number[]): number => forwardSolve(lower, x).reduce((total, value) => total + value * value, 0);
  const logQuadratic = (x: readonly number[]): number => {
    const scale = powerOfTwoScale(x);
    return (
      logSumOfSquares(
        forwardSolve(
          lower,
          x.map((value) => value / scale),
        ),
      ) +
      2 * Math.log(scale)
    );
  };
  return { logDeterminant, quadratic, logQuadratic };
}
