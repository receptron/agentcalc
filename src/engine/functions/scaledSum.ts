/**
 * Sums carried as mantissa × 2^exponent, for running totals (a descent's violation) whose plain sum
 * could pass the largest number while every term is finite, or whose terms span more than the number
 * range. Pure.
 */

import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

/** Σ of non-negative terms in order, each first scaled by 2^−e for e the largest term's binary exponent: to the
 *  last digit of the plain sum (a term the shift rounds is over 2^1000 below the largest, and with no cancellation
 *  the sum is at least the largest), and finite for finite terms. Terms of both signs can cancel past that. */
export function scaledSum(terms: readonly number[]): ScaledNumber {
  const exponent = scaleExponent(terms);
  return { mantissa: terms.reduce((sum, term) => sum + timesPowerOfTwo(term, -exponent), 0), exponent };
}

/** left + right, on the larger of their exponents; a zero sum adds nothing, its exponent carrying no scale. */
export function scaledAdd(left: ScaledNumber, right: ScaledNumber): ScaledNumber {
  if (left.mantissa === 0) return right;
  if (right.mantissa === 0) return left;
  const exponent = Math.max(left.exponent, right.exponent);
  const onExponent = ({ mantissa, exponent: own }: ScaledNumber): number => timesPowerOfTwo(mantissa, own - exponent);
  return { mantissa: onExponent(left) + onExponent(right), exponent };
}

/** numerator / denominator as a plain number: to the last digit where the quotient is a normal number, within one
 *  of the smallest numbers where it is subnormal (the mantissas' quotient rounds before the exponent is restored), 0
 *  where it underflows, ±Infinity where it overflows, NaN for 0 / 0. */
export const scaledRatio = (numerator: ScaledNumber, denominator: ScaledNumber): number =>
  timesPowerOfTwo(numerator.mantissa / denominator.mantissa, numerator.exponent - denominator.exponent);
