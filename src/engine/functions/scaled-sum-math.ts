/**
 * Numbers carried as a mantissa and a power of two (scaledNumber.ts) and added at a common exponent, so
 * terms that each pass the number range still add to an answer within it. Every scaling is exact. Pure.
 */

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
export function scaledSum(parts: readonly ScaledNumber[]): number {
  const top = Math.max(...parts.filter((part) => part.mantissa !== 0).map((part) => part.exponent), 0);
  const sum = parts.reduce((total, part) => total + timesPowerOfTwo(part.mantissa, part.exponent - top), 0);
  return timesPowerOfTwo(sum, top);
}

const SMALLEST_NORMAL = 2 ** -1022;

/** The partial sums of values with Neumaier's compensation: the rounding of each addition is carried apart
 *  and added back, so a residual far below the running sum survives the large terms' cancelling. */
export function compensatedPartialSums(values: readonly number[]): number[] {
  const state = { sum: 0, carried: 0 };
  return values.map((value) => {
    const next = state.sum + value;
    state.carried += Math.abs(state.sum) >= Math.abs(value) ? state.sum - next + value : value - next + state.sum;
    state.sum = next;
    return state.sum + state.carried;
  });
}

const compensatedTotal = (values: readonly number[]): number => compensatedPartialSums(values).at(-1) ?? 0;

/** Σ of the terms, compensated: in plain doubles while that stays finite, else the terms scaled by the power of two that
 *  brings the largest near 1 and added with compensation, those the scaling would make subnormal added
 *  apart, so a residual left when the large terms cancel is kept; Infinity when the sum passes the number range. */
export function overflowingSum(terms: readonly number[]): number {
  const plain = compensatedTotal(terms);
  if (Number.isFinite(plain)) return plain;
  const exponent = scaleExponent(terms);
  const isSmall = (value: number): boolean => Math.abs(value) < timesPowerOfTwo(SMALLEST_NORMAL, exponent);
  const large = compensatedTotal(
    scaledBy(
      terms.filter((value) => !isSmall(value)),
      exponent,
    ),
  );
  const small = compensatedTotal(terms.filter(isSmall));
  return scaledSum([{ mantissa: large, exponent }, binarySplit(small)]);
}
