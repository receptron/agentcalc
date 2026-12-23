/**
 * Column means and the covariance divided by the row count, as numpy forms them for MinCovDet. Pure.
 */

import type { Matrix } from "./matrix-math";

/** The column means of `rows`. */
export const meanOf = (rows: readonly (readonly number[])[]): number[] =>
  (rows[0] ?? []).map((_, column) => rows.reduce((sum, row) => sum + (row[column] ?? 0), 0) / rows.length);

/** The covariance about `location` divided by the row count, as numpy's `cov(bias=True)`. */
export function biasedCovariance(rows: readonly (readonly number[])[], location: readonly number[]): Matrix {
  const deviations = rows.map((row) => row.map((value, column) => value - (location[column] ?? 0)));
  return location.map((_, i) => location.map((_unused, j) => deviations.reduce((sum, row) => sum + (row[i] ?? 0) * (row[j] ?? 0), 0) / rows.length));
}
