/**
 * IMPUTE's "knn" rule, as scikit-learn's KNNImputer(n_neighbors=k) with uniform weights: a missing value
 * is the mean of that column over the k rows nearest by nan_euclidean distance among the rows that have
 * the column, nearer rows first and rows at the same distance in row order. A row sharing no known
 * column with any of them takes the column's mean. Rows are numbers, NaN where a value is missing. Pure.
 *
 * Distances are compared exactly: each double is a whole number of units of 2^-1074, so a squared
 * distance is an exact BigInt, and no difference overflows, underflows or is lost in a sum.
 */

import { exactMean } from "./exactMoments";
import { unitsOf } from "./exactRational";

/** A row's cells as exact units, undefined where missing. */
export type UnitRow = readonly (bigint | undefined)[];

export const unitRow = (row: readonly number[]): UnitRow => row.map((value) => (Number.isNaN(value) ? undefined : unitsOf(value)));

/** nan_euclidean's square over the columns two rows share, as Σ squared differences and the count shared;
 *  the distance² is columns / shared · that sum, so two distances compare by crossing the counts. */
export interface SharedSquares {
  squares: bigint;
  shared: bigint;
}

export function sharedSquares(first: UnitRow, second: UnitRow): SharedSquares {
  return first.reduce<SharedSquares>(
    (total, value, column) => {
      const other = second[column];
      if (value === undefined || other === undefined) return total;
      return { squares: total.squares + (value - other) ** 2n, shared: total.shared + 1n };
    },
    { squares: 0n, shared: 0n },
  );
}

/** Negative when `a` is nearer than `b`: squaresₐ/sharedₐ against squares_b/shared_b, exactly. */
export function compareDistance(a: SharedSquares, b: SharedSquares): number {
  const left = a.squares * b.shared;
  const right = b.squares * a.shared;
  return left < right ? -1 : left > right ? 1 : 0;
}

/** The other rows sharing a column with row `at`, nearest first and rows at one distance in row order.
 *  Only row `at` is held in exact units; each other row is converted as it is measured. */
export function donorOrder(rows: readonly (readonly number[])[], at: number): number[] {
  const self = unitRow(rows[at] ?? []);
  const reach = rows.map((row) => sharedSquares(self, unitRow(row)));
  const none: SharedSquares = { squares: 0n, shared: 0n };
  return rows
    .map((_, index) => index)
    .filter((index) => index !== at && (reach[index]?.shared ?? 0n) > 0n)
    .sort((a, b) => compareDistance(reach[a] ?? none, reach[b] ?? none) || a - b);
}

/** The value KNNImputer gives a row (whose donor order is given) in `column`: the mean of its k nearest
 *  donors that know the column, or `columnMean` when none does. */
export function knnValue(rows: readonly (readonly number[])[], order: readonly number[], column: number, k: number, columnMean: number): number {
  const values = order.map((index) => rows[index]?.[column] ?? Number.NaN).filter((value) => !Number.isNaN(value));
  return values.length > 0 ? exactMean(values.slice(0, k)) : columnMean;
}
