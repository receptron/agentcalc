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
  return largest > 0 && Number.isFinite(largest) ? 2 ** Math.floor(Math.log2(largest)) : 1;
}

/** Each column divided by its own scale. */
export const rescaledColumns = (rows: readonly (readonly number[])[], scales: readonly number[]): number[][] =>
  rows.map((row) => row.map((value, col) => value / (scales[col] ?? 1)));

/** Each column's power-of-two scale over every row of every block. */
export const columnScales = (blocks: readonly (readonly (readonly number[])[])[]): number[] =>
  (blocks[0]?.[0] ?? []).map((_first, col) => powerOfTwoScale(blocks.flatMap((rows) => rows.map((row) => row[col] ?? 0))));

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
