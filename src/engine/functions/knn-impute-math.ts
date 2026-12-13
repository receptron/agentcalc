/**
 * IMPUTE's "knn" rule, as scikit-learn's KNNImputer(n_neighbors=k) with uniform weights: a missing value
 * is the mean of that column over the k rows nearest by nan_euclidean distance among the rows that have
 * the column, nearer rows first and rows at the same distance in row order. A row sharing no known
 * column with any of them takes the column's mean. Rows are numbers, NaN where a value is missing. Pure.
 */

import { sampleMean } from "./sampleMean";

/** nan_euclidean: √(columns / shared · Σ shared squared differences), NaN when no column is known in both. */
export function nanEuclidean(first: readonly number[], second: readonly number[]): number {
  const shared = first.map((value, column) => [value, second[column] ?? Number.NaN]).filter(([a, b]) => !Number.isNaN(a) && !Number.isNaN(b));
  if (shared.length === 0) return Number.NaN;
  const squares = shared.reduce((sum, [a = 0, b = 0]) => sum + (a - b) ** 2, 0);
  return Math.sqrt((first.length / shared.length) * squares);
}

interface Donor {
  value: number;
  distance: number;
  row: number;
}

const byDistanceThenRow = (a: Donor, b: Donor): number => a.distance - b.distance || a.row - b.row;

/** Row `at`'s distance from every row. */
export const distancesFrom = (rows: readonly (readonly number[])[], at: number): number[] => rows.map((row) => nanEuclidean(rows[at] ?? [], row));

/** The rows that know `column`, with their value there and their distance from row `at`. */
function donorsFor(rows: readonly (readonly number[])[], distances: readonly number[], at: number, column: number): Donor[] {
  return rows
    .map((row, index) => ({ value: row[column] ?? Number.NaN, distance: distances[index] ?? Number.NaN, row: index }))
    .filter((donor) => donor.row !== at && !Number.isNaN(donor.value));
}

/** The value KNNImputer gives row `at` (whose distances are given) in `column`: its k nearest donors'
 *  mean, or the column's mean when no donor is at a known distance. */
export function knnValue(rows: readonly (readonly number[])[], distances: readonly number[], at: number, column: number, k: number): number {
  const donors = donorsFor(rows, distances, at, column);
  const reachable = donors.filter((donor) => !Number.isNaN(donor.distance)).sort(byDistanceThenRow);
  const chosen = reachable.length > 0 ? reachable.slice(0, k) : donors;
  return sampleMean(chosen.map((donor) => donor.value));
}
