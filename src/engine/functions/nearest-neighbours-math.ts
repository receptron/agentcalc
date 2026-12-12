/**
 * k-nearest neighbours as scikit-learn 1.10.0's KNeighborsClassifier and KNeighborsRegressor answer them with the
 * Euclidean distance: the k training rows nearest a point, ties in distance taken by training order; weights
 * "uniform" (each 1) or "distance" (1/d, and when a neighbour lies at distance 0, those at 0 alone with weight 1).
 * The classifier's probabilities are each class's share of the weight; the regressor answers the weighted mean. Pure.
 */

import type { Matrix } from "./matrix-math";

export const NEIGHBOUR_WEIGHTS = ["uniform", "distance"] as const;
export type NeighbourWeights = (typeof NEIGHBOUR_WEIGHTS)[number];

/** A neighbour: its training row and its weight. */
interface Neighbour {
  index: number;
  weight: number;
}

const distance = (a: readonly number[], b: readonly number[]): number => Math.sqrt(a.reduce((total, value, j) => total + (value - (b[j] ?? 0)) ** 2, 0));

/** The k nearest training rows to x, nearest first, ties by training order, weighted as asked. */
export function nearestNeighbours(rows: Matrix, x: readonly number[], k: number, weights: NeighbourWeights): Neighbour[] {
  const nearest = rows
    .map((row, index) => ({ index, distance: distance(row, x) }))
    .toSorted((a, b) => a.distance - b.distance || a.index - b.index)
    .slice(0, k);
  if (weights === "uniform") return nearest.map(({ index }) => ({ index, weight: 1 }));
  const exact = nearest.some((each) => each.distance === 0);
  return nearest.map(({ index, distance: d }) => ({ index, weight: exact ? (d === 0 ? 1 : 0) : 1 / d }));
}

/** Each class's share of the neighbours' weight. */
export function neighbourProbabilities(neighbours: Neighbour[], codes: readonly number[], classes: number): number[] {
  const totals = Array.from({ length: classes }, () => 0);
  neighbours.forEach(({ index, weight }) => {
    const code = codes[index] ?? 0;
    totals[code] = (totals[code] ?? 0) + weight;
  });
  const sum = totals.reduce((total, value) => total + value, 0);
  return totals.map((value) => value / sum);
}

/** The neighbours' weighted mean of y. */
export function neighbourMean(neighbours: Neighbour[], y: readonly number[]): number {
  const weight = neighbours.reduce((total, each) => total + each.weight, 0);
  return neighbours.reduce((total, each) => total + each.weight * (y[each.index] ?? 0), 0) / weight;
}
