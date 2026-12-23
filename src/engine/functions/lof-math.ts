/**
 * The local outlier factor as scikit-learn's LocalOutlierFactor computes it over a square table of distances: each
 * row's k nearest other rows (k at most one fewer than the rows), the reachability distance max(k-distance of the
 * neighbour, distance), the local reachability density 1/(mean reachability + 1e-10), and the factor, the mean of
 * the neighbours' densities over the row's own: near 1 inside a cluster, well above 1 for an outlier.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { Matrix } from "./matrix-math";
import { sampleMean } from "./sampleMean";

// scikit-learn's default n_neighbors.
export const DEFAULT_NEIGHBORS = 20;
// scikit-learn adds this to the mean reachability so rows that coincide do not divide by 0.
const DENSITY_ALLOWANCE = 1e-10;

/** Each row's k nearest other rows, nearest first, a tie going to the earlier row. */
function nearestRows(distances: Matrix, k: number): number[][] {
  return distances.map((row, at) =>
    row
      .map((_, other) => other)
      .filter((other) => other !== at)
      .sort((left, right) => (row[left] ?? 0) - (row[right] ?? 0) || left - right)
      .slice(0, k),
  );
}

export function localOutlierFactors(distances: Matrix, neighbors: number): number[] | SpreadsheetError {
  if (distances.length < 2 || !Number.isInteger(neighbors) || neighbors < 1) return NUM_ERROR;
  const near = nearestRows(distances, Math.min(neighbors, distances.length - 1));
  const kDistance = near.map((rows, at) => distances[at]?.[rows.at(-1) ?? at] ?? 0);
  const reach = (at: number, other: number): number => Math.max(kDistance[other] ?? 0, distances[at]?.[other] ?? 0);
  const density = near.map((rows, at) => 1 / (sampleMean(rows.map((other) => reach(at, other))) + DENSITY_ALLOWANCE));
  return near.map((rows, at) => sampleMean(rows.map((other) => (density[other] ?? 0) / (density[at] ?? 1))));
}
