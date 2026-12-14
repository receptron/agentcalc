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

/** p and q as their sum's double and its rounding error, exactly (Knuth's TwoSum). */
function twoSum(p: number, q: number): [number, number] {
  const sum = p + q;
  const back = sum - p;
  return [sum, p - (sum - back) + (q - back)];
}

/** Partials with value added exactly: each addition's rounding is kept as a further partial (Shewchuk 1997,
 *  the method of Python's math.fsum), so no residual is lost however the larger terms cancel. */
function withValue(partials: readonly number[], value: number): number[] {
  const kept: number[] = [];
  const carried = partials.reduce((sum, partial) => {
    const [high, low] = twoSum(sum, partial);
    if (low !== 0) kept.push(low);
    return high;
  }, value);
  return [...kept, carried];
}

/** The partial sums of values, each the rounded value of the exact sum so far. */
export function exactPartialSums(values: readonly number[]): number[] {
  const state: { partials: number[] } = { partials: [] };
  return values.map((value) => {
    state.partials = withValue(state.partials, value);
    return state.partials.reduce((sum, partial) => sum + partial, 0);
  });
}

const exactTotal = (values: readonly number[]): number => exactPartialSums(values).at(-1) ?? 0;

/** Σ of the terms, added exactly: in plain doubles while that stays finite, else the terms scaled by the power of two that
 *  brings the largest near 1 and added exactly, those the scaling would make subnormal added
 *  apart, so a residual left when the large terms cancel is kept; Infinity when the sum passes the number range. */
export function overflowingSum(terms: readonly number[]): number {
  const plain = exactTotal(terms);
  if (Number.isFinite(plain)) return plain;
  const exponent = scaleExponent(terms);
  const isSmall = (value: number): boolean => Math.abs(value) < timesPowerOfTwo(SMALLEST_NORMAL, exponent);
  const large = exactTotal(
    scaledBy(
      terms.filter((value) => !isSmall(value)),
      exponent,
    ),
  );
  const small = exactTotal(terms.filter(isSmall));
  return scaledSum([{ mantissa: large, exponent }, binarySplit(small)]);
}
