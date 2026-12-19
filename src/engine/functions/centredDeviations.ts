/**
 * Deviations from a sample's mean, and sums of their squares and products, for values far from 0
 * against their spread: there the mean is rounded to a double, and a mean off by its rounding biases
 * every deviation the same way (skewness, kurtosis) and adds to every sum (variance, regression).
 */

import { sampleMean } from "./sampleMean";
import { compensatedDot } from "./compensatedDot";
import { compensatedSum } from "./multivariate-sample-math";

/** The deviations from the mean, less their own mean: the mean of values far from 0 is rounded to
 *  its nearest double, and taking out what the deviations then average leaves them centred at 0. */
export function deviationsFromMean(values: readonly number[]): number[] {
  const center = sampleMean(values);
  const firstPass = values.map((value) => value - center);
  const remainder = firstPass.reduce((sum, deviation) => sum + deviation, 0) / values.length;
  return firstPass.map((deviation) => deviation - remainder);
}

/**
 * Σ(a − ā)(b − b̄) from deviations `left` and `right` taken about means rounded to a double: their sum of
 * products, each rounding error carried beside it (compensatedDot.ts), less (Σleft·Σright)/n, which is what the rounding of the means added (Chan, Golub and
 * LeVeque's corrected two-pass). For data near 0 against its spread the correction is below the sum's
 * last digit and the sum stays exactly as it was.
 */
export function correctedSumOfProducts(left: readonly number[], right: readonly number[]): number {
  const products = compensatedDot(left, right);
  return left.length === 0 ? products : products - (compensatedSum(left) * compensatedSum(right)) / left.length;
}

/** Σ(d − d̄)² of deviations, by the same correction; never below 0, which the correction's own rounding
 *  could otherwise reach for values that barely vary. */
export const correctedSumOfSquares = (deviations: readonly number[]): number => Math.max(0, correctedSumOfProducts(deviations, deviations));
