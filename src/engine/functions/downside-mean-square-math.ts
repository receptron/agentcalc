/**
 * The mean of the squared shortfalls, mean(min(x, 0)²), that SORTINO's downside deviation roots. Pure.
 */

import { compensatedSum } from "./multivariate-sample-math";

/** Squares summed compensated, as a plain sum drops every square below half the running sum's last unit, so the
 *  answer would depend on the order; a compensated sum that is not finite keeps the plain one, since ∞ − ∞ is NaN. */
export function downsideMeanSquare(excess: readonly number[]): number {
  const squares = excess.map((value) => Math.min(value, 0) ** 2);
  const compensated = compensatedSum(squares);
  const sum = Number.isFinite(compensated) ? compensated : squares.reduce((total, square) => total + square, 0);
  return sum / excess.length;
}
