/**
 * A sample's mean and the variance of that mean as exact rationals in units of 2^−1074 (exactRational.ts):
 * the sums of the values and of their squares are exact BigInts, so the mean is Σu / n units and the
 * variance of the mean (n·Σu² − (Σu)²) / (n²(n − 1)) units². Every answer built from them is rounded
 * once, where it is shown. Pure.
 */

import { nearestOf, nearestRootOf, ratio, unitsOf, UNIT_EXPONENT, type Rational } from "./exactRational";

export interface ExactMoments {
  count: bigint;
  /** The mean, in units. */
  mean: Rational;
  /** The variance of the mean (the sample variance over n), in units squared. */
  meanVariance: Rational;
}

/** The moments of two or more values. */
export function exactMoments(values: readonly number[]): ExactMoments {
  const units = values.map(unitsOf);
  const count = BigInt(values.length);
  const sum = units.reduce((total, unit) => total + unit, 0n);
  const spread = count * units.reduce((total, unit) => total + unit * unit, 0n) - sum * sum;
  return { count, mean: ratio(sum, count), meanVariance: ratio(spread, count * count * (count - 1n)) };
}

/** A rational number of units as the nearest double. */
export const unitsValue = (value: Rational): number => nearestOf(value, UNIT_EXPONENT);

/** The mean of finite values as the double nearest its exact value: no sum overflows or cancels. */
export const exactMean = (values: readonly number[]): number =>
  unitsValue(
    ratio(
      values.reduce((total, value) => total + unitsOf(value), 0n),
      BigInt(values.length),
    ),
  );

/** The square root of a rational number of units squared, as the nearest double. */
export const unitsRoot = (value: Rational): number => nearestRootOf(value, UNIT_EXPONENT);
