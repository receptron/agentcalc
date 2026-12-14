/**
 * Numbers carried as a mantissa and a power of two (scaledNumber.ts) and added at a common exponent, so
 * terms that each pass the number range still add to an answer within it. Every scaling is exact. Pure.
 */

import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

/** x as m·2^e exactly, with |m| near 1 (between 1 and 2 but for Math.log2's rounding), or {0, 0} for 0. */
export function binarySplit(x: number): ScaledNumber {
  if (x === 0) return { mantissa: 0, exponent: 0 };
  const exponent = Math.floor(Math.log2(Math.abs(x)));
  return { mantissa: timesPowerOfTwo(x, -exponent), exponent };
}

/** Σ of scaled numbers, each brought to the largest one's exponent before adding, so terms that pass the
 *  number range on their own still sum to an answer within it. */
export function scaledSum(parts: readonly ScaledNumber[]): number {
  const top = Math.max(...parts.filter((part) => part.mantissa !== 0).map((part) => part.exponent), 0);
  const sum = parts.reduce((total, part) => total + timesPowerOfTwo(part.mantissa, part.exponent - top), 0);
  return timesPowerOfTwo(sum, top);
}
