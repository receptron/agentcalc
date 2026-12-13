/**
 * What the multivariate tests and densities share: column means, the sample covariance (n − 1, as
 * numpy's cov), and a positive definite matrix's Cholesky factor used for its log-determinant and the
 * quadratic form xᵀA⁻¹x. A matrix MCHOLESKY refuses is refused here the same way. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { cholesky } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";

type Read<T> = T | SpreadsheetError;

/** A positive definite matrix through its Cholesky factor. */
export interface DefiniteMatrix {
  logDeterminant: number;
  /** xᵀA⁻¹x. */
  quadratic: (x: readonly number[]) => number;
}

/** Each column's mean. */
export const columnMeans = (rows: readonly (readonly number[])[]): number[] =>
  (rows[0] ?? []).map((_first, col) => rows.reduce((total, row) => total + (row[col] ?? 0), 0) / rows.length);

/** The sample covariance of the columns, divided by n − 1. */
export function sampleCovariance(rows: readonly (readonly number[])[]): Matrix {
  const means = columnMeans(rows);
  const centred = rows.map((row) => row.map((value, col) => value - (means[col] ?? 0)));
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

/** The matrix's log-determinant and quadratic form, or MCHOLESKY's refusal (#VALUE! not symmetric,
 *  #NUM! not positive definite). */
export function definite(matrix: Matrix): Read<DefiniteMatrix> {
  const lower = cholesky(matrix);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const logDeterminant = 2 * lower.reduce((total, row, i) => total + Math.log(row[i] ?? 1), 0);
  const quadratic = (x: readonly number[]): number => forwardSolve(lower, x).reduce((total, value) => total + value * value, 0);
  return { logDeterminant, quadratic };
}
