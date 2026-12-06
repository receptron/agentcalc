/**
 * The bit-level comparisons and guarded arithmetic FORECAST.ETS's series preparation runs on, ported from
 * formulon's `src/eval/ets_series_internal.h` (Apache-2.0, https://github.com/libraz/formulon).
 */

export const DBL_MIN = 2.2250738585072014e-308;
const DBL_MAX = Number.MAX_VALUE;
const UINT32_MAX = 4294967295;
// The largest double whose top 16 bits are zero is just below 2^-1026.
const TOP_BITS_ZERO_BOUND = 2 ** -1026;

const bitView = new DataView(new ArrayBuffer(8));
const bitsOf = (value: number): bigint => {
  bitView.setFloat64(0, value);
  return bitView.getBigInt64(0);
};

/** The doubles compared as signed 64-bit patterns, negatives reversed: numeric order with -0 below +0. */
export function compareBits(left: number, right: number): -1 | 0 | 1 {
  if (left < right) return -1;
  if (left > right) return 1;
  if (left === right) {
    const [leftNegative, rightNegative] = [Object.is(left, -0), Object.is(right, -0)];
    if (leftNegative === rightNegative) return 0;
    return leftNegative ? -1 : 1;
  }
  const [leftBits, rightBits] = [bitsOf(left), bitsOf(right)];
  if (leftBits === rightBits) return 0;
  const bothNegative = (leftBits & rightBits) < 0n;
  return leftBits < rightBits !== bothNegative ? -1 : 1;
}

/** Whether the top 16 bits are zero: +0 or a positive value below 2^-1026. */
export const topBitsZero = (value: number): boolean => value >= 0 && !Object.is(value, -0) && value < TOP_BITS_ZERO_BOUND;

export const signBitSet = (value: number): boolean => value < 0 || Object.is(value, -0);

/** |value| truncated into 0…2^32−1; 0 for NaN. */
export function toUint32(value: number): number {
  const magnitude = Math.abs(value);
  if (Number.isNaN(magnitude)) return 0;
  return magnitude >= UINT32_MAX ? UINT32_MAX : Math.trunc(magnitude);
}

/** left / right, 0 for a divisor below DBL_MIN or a quotient past DBL_MAX or below DBL_MIN. */
export function divZero(left: number, right: number): number {
  if (Math.abs(right) < DBL_MIN) return 0;
  const quotient = left / right;
  return Math.abs(quotient) > DBL_MAX || Math.abs(quotient) < DBL_MIN ? 0 : quotient;
}
