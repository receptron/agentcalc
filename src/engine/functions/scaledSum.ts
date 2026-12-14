/**
 * Sums carried as mantissa × 2^exponent, for running totals (a descent's violation) whose plain sum
 * could pass the largest number while every term is finite. Pure.
 */

import { scaleExponent } from "./equilibration";
import { normalised, timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

/** Σ of non-negative terms in order: the plain sum (exponent 0) while it is finite, so to the last digit of the
 *  sum scikit-learn takes; past the largest number, each term first scaled by 2^−e for e the largest term's binary
 *  exponent, which keeps the sum finite for finite terms. */
export function scaledSum(terms: readonly number[]): ScaledNumber {
  const plain = terms.reduce((sum, term) => sum + term, 0);
  if (Number.isFinite(plain)) return { mantissa: plain, exponent: 0 };
  const exponent = scaleExponent(terms);
  return { mantissa: terms.reduce((sum, term) => sum + timesPowerOfTwo(term, -exponent), 0), exponent };
}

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
