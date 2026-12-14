/**
 * What the multivariate tests and densities share: column means, the sample covariance (n − 1, as
 * numpy's cov), and a positive definite matrix's Cholesky factor used for its log-determinant and the
 * quadratic form xᵀA⁻¹x. A matrix MCHOLESKY refuses is refused here the same way, and so is one whose
 * factor only rounding keeps positive. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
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

/** Each column's mean, accumulated as offsets from the first row so that a constant column's mean is
 *  exactly its value (summing 0.1 three times and dividing does not give 0.1). */
export function columnMeans(rows: readonly (readonly number[])[]): number[] {
  const [first = []] = rows;
  return first.map((origin, col) => origin + rows.reduce((total, row) => total + ((row[col] ?? 0) - origin), 0) / rows.length);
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
  return means.map((_mean, i) => means.map((_other, j) => centred.reduce((total, row) => total + (row[i] ?? 0) * (row[j] ?? 0), 0) / (rows.length - 1)));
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

/** scipy's cut-off for a singular covariance (_eigvalsh_to_eps): 10⁶·ε of the largest scale. */
const SINGULAR_SHARE = 1e6 * Number.EPSILON;

/** Whether a pivot is too small to tell from rounding: its square at or below scipy's share of the largest
 *  diagonal entry. A pivot's square is at least the smallest eigenvalue and the diagonal at most the largest,
 *  so every matrix refused here scipy refuses too. */
function roundedPivot(matrix: Matrix, lower: Matrix): boolean {
  const largest = matrix.reduce((most, row, i) => Math.max(most, row[i] ?? 0), 0);
  return lower.some((row, i) => (row[i] ?? 0) ** 2 <= SINGULAR_SHARE * largest);
}

/** The matrix's log-determinant and quadratic form, or MCHOLESKY's refusal (#VALUE! not symmetric,
 *  #NUM! not positive definite, or positive only by rounding). */
export function definite(matrix: Matrix): Read<DefiniteMatrix> {
  const lower = cholesky(matrix);
  if (isSpreadsheetErrorValue(lower)) return lower;
  if (roundedPivot(matrix, lower)) return NUM_ERROR;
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
