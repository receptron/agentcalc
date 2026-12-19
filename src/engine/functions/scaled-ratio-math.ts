/**
 * A sample's mean over a spread carried as a ScaledNumber, times √periods, for SHARPE and SORTINO where the plain
 * mean or the spread is not a double though the annualised ratio is. Pure.
 */

import { dyadicScaledSum } from "./dyadic-sum-math";
import { binaryParts, scaledProduct } from "./scaled-power-math";
import type { ScaledNumber } from "./scaledNumber";
import { scaledRatio } from "./scaledSum";

/** (Σ values / n) / spread · √periods for finite values and periods above 0, every power of two carried apart until
 *  the end. It rounds the exact sum to 53 bits, √periods, their product, n times the spread's mantissa, the quotient,
 *  and a subnormal answer once more as its power is restored. */
export function annualisedScaledRatio(values: readonly number[], spread: ScaledNumber, periodsPerYear: number): number {
  const sum = dyadicScaledSum(values.map((value): [number, number] => [value, 0]));
  const numerator = scaledProduct(sum, binaryParts(Math.sqrt(periodsPerYear)));
  return scaledRatio(numerator, scaledProduct(spread, { mantissa: values.length, exponent: 0 }));
}
