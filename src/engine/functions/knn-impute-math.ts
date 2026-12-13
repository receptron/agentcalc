/**
 * IMPUTE's "knn" rule, as scikit-learn's KNNImputer(n_neighbors=k) with uniform weights: a missing value
 * is the mean of that column over the k rows nearest by nan_euclidean distance among the rows that have
 * the column, nearer rows first and rows at the same distance in row order. A row sharing no known
 * column with any of them takes the column's mean. Rows are numbers, NaN where a value is missing. Pure.
 */

import { exactMean } from "./exactMoments";

// Differences whose squares, summed, can neither overflow nor lose digits to underflow beside the largest.
const SAFE_SQUARING = { low: 2 ** -500, high: 2 ** 500 };

const sumOfSquares = (values: readonly number[], scale: number): number => values.reduce((sum, value) => sum + (value / scale) ** 2, 0);

/** nan_euclidean: √(columns / shared · Σ shared squared differences), NaN when no column is known in both.
 *  Where the squares overflow or underflow, the differences are scaled by the largest first. */
export function nanEuclidean(first: readonly number[], second: readonly number[]): number {
  const differences = first.flatMap((value, column) => {
    const other = second[column] ?? Number.NaN;
    return Number.isNaN(value) || Number.isNaN(other) ? [] : [Math.abs(value - other)];
  });
  if (differences.length === 0) return Number.NaN;
  const weight = first.length / differences.length;
  const largest = differences.reduce((widest, difference) => Math.max(widest, difference), 0);
  if (largest === 0 || !Number.isFinite(largest)) return largest;
  if (largest >= SAFE_SQUARING.low && largest <= SAFE_SQUARING.high) return Math.sqrt(weight * sumOfSquares(differences, 1));
  return largest * Math.sqrt(weight * sumOfSquares(differences, largest));
}

/** The other rows at a known distance from row `at`, nearest first and rows at one distance in row order. */
export function donorOrder(rows: readonly (readonly number[])[], at: number): number[] {
  const self = rows[at] ?? [];
  const distances = rows.map((row) => nanEuclidean(self, row));
  return rows
    .map((_, index) => index)
    .filter((index) => index !== at && !Number.isNaN(distances[index] ?? Number.NaN))
    .sort((a, b) => (distances[a] ?? 0) - (distances[b] ?? 0) || a - b);
}

/** The value KNNImputer gives a row (whose donor order is given) in `column`: the mean of its k nearest
 *  donors that know the column, or `columnMean` when none does. */
export function knnValue(rows: readonly (readonly number[])[], order: readonly number[], column: number, k: number, columnMean: number): number {
  const values = order.map((index) => rows[index]?.[column] ?? Number.NaN).filter((value) => !Number.isNaN(value));
  return values.length > 0 ? exactMean(values.slice(0, k)) : columnMean;
}
