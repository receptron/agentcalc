/**
 * Each value less its sample's mean, for statistics that weigh deviations unevenly (skewness,
 * kurtosis), where a mean off by its rounding biases every deviation the same way.
 */

import { sampleMean } from "./sampleMean";

/** The deviations from the mean, less their own mean: the mean of values far from 0 is rounded to
 *  its nearest double, and taking out what the deviations then average leaves them centred at 0. */
export function deviationsFromMean(values: readonly number[]): number[] {
  const center = sampleMean(values);
  const firstPass = values.map((value) => value - center);
  const remainder = firstPass.reduce((sum, deviation) => sum + deviation, 0) / values.length;
  return firstPass.map((deviation) => deviation - remainder);
}
