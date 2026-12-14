/**
 * Numbers carried as a mantissa and a power of two (scaledNumber.ts) and added at a common exponent, so
 * terms that each pass the number range still add to an answer within it. Every scaling is exact. Pure.
 * Not scaledSum.ts's scaledAdd: that adds pairwise on each pair's larger exponent and stays scaled, so a subnormal
 * mantissa among cancelling parts rounds differently and the two answers can differ in the last digits.
 */

import { exactPartials, roundedSum, withValue } from "./exact-sum-math";
import { scaledBy, scaleExponent } from "./pairScale";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

/** x as m·2^e exactly, with |m| near 1 (between 1 and 2 but for Math.log2's rounding), or {0, 0} for 0. */
export function binarySplit(x: number): ScaledNumber {
  if (x === 0) return { mantissa: 0, exponent: 0 };
  const exponent = Math.floor(Math.log2(Math.abs(x)));
  return { mantissa: timesPowerOfTwo(x, -exponent), exponent };
}

/** Σ of scaled numbers, each brought to the largest one's exponent before adding, so terms that pass the
 *  number range on their own still sum to an answer within it. */
export function sumAtCommonExponent(parts: readonly ScaledNumber[]): number {
  const top = Math.max(...parts.filter((part) => part.mantissa !== 0).map((part) => part.exponent), 0);
  const sum = parts.reduce((total, part) => total + timesPowerOfTwo(part.mantissa, part.exponent - top), 0);
  return timesPowerOfTwo(sum, top);
}

const SMALLEST_NORMAL = 2 ** -1022;

/** Σ of the terms, added exactly (exact-sum-math.ts); where the exact partials pass the number range on the way, the
 *  terms the scaling by a power of two would keep normal are added scaled, their partials brought back, and
 *  the rest added to those, so a residual is kept however the groups cancel. Where a partial alone passes the
 *  range the sum is the scaled one rounded and brought back, the small terms counted by the sign of their
 *  total only (as the least subnormal), which can misround where large terms near the split cancel against them. */
export function overflowingSum(terms: readonly number[]): number {
  const plain = roundedSum(exactPartials(terms));
  if (Number.isFinite(plain)) return plain;
  const exponent = scaleExponent(terms);
  const isSmall = (value: number): boolean => Math.abs(value) < timesPowerOfTwo(SMALLEST_NORMAL, exponent);
  const large = exactPartials(
    scaledBy(
      terms.filter((value) => !isSmall(value)),
      exponent,
    ),
  );
  const unscaled = large.map((partial) => timesPowerOfTwo(partial, exponent));
  const small = terms.filter(isSmall);
  if (unscaled.every(Number.isFinite)) return roundedSum(small.reduce<number[]>(withValue, unscaled));
  const sticky = Math.sign(roundedSum(exactPartials(small))) * Number.MIN_VALUE;
  return timesPowerOfTwo(roundedSum(withValue(large, sticky)), exponent);
}
