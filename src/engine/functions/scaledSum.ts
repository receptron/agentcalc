/**
 * Sums carried as mantissa × 2^exponent, for running totals (a descent's violation) whose plain sum
 * could pass the largest number while every term is finite. Pure.
 * Not scaled-sum-math.ts's sumAtCommonExponent: that brings every part to the largest exponent before one plain
 * sum, so it cannot carry a running total past the range, and it rounds a subnormal mantissa differently.
 */

import { normalised, timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

/** Σ of non-negative terms in order, added as plain numbers until an addition would pass the largest number; that
 *  sum and the rest are then carried on an exponent. So a finite sum is the plain sum (exponent 0), to the last digit
 *  of the sum scikit-learn takes, and an overflowing one is the exact sum rounded at each addition, as the same terms
 *  halved would be where halving keeps them exact (a halved subnormal term rounds first, so it can differ). */
export const scaledSum = (terms: readonly number[]): ScaledNumber =>
  terms.reduce<ScaledNumber>((sum, term) => scaledAdd(sum, { mantissa: term, exponent: 0 }), { mantissa: 0, exponent: 0 });

/** The two on the larger of their exponents, added. */
function addedOnLargerExponent(left: ScaledNumber, right: ScaledNumber): ScaledNumber {
  const exponent = Math.max(left.exponent, right.exponent);
  const onExponent = ({ mantissa, exponent: own }: ScaledNumber): number => timesPowerOfTwo(mantissa, own - exponent);
  return { mantissa: onExponent(left) + onExponent(right), exponent };
}

/** left + right: as they stand while that is finite, else with both brought near 1 first; a zero sum adds
 *  nothing, its exponent carrying no scale. */
export function scaledAdd(left: ScaledNumber, right: ScaledNumber): ScaledNumber {
  if (left.mantissa === 0) return right;
  if (right.mantissa === 0) return left;
  const sum = addedOnLargerExponent(left, right);
  return Number.isFinite(sum.mantissa) ? sum : addedOnLargerExponent(normalised(left), normalised(right));
}

/** numerator / denominator as a plain number, the mantissas first brought near 1 so that their quotient is a normal
 *  number: to the last digit where the quotient is normal, within one of the smallest numbers where it is subnormal
 *  (the mantissas' quotient rounds before the exponent is restored), 0 where it underflows, ±Infinity where it
 *  overflows, NaN for 0 / 0. */
export function scaledRatio(numerator: ScaledNumber, denominator: ScaledNumber): number {
  const top = normalised(numerator);
  const bottom = normalised(denominator);
  return timesPowerOfTwo(top.mantissa / bottom.mantissa, top.exponent - bottom.exponent);
}
