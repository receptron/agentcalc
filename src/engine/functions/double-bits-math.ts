/** A double's bit pattern as an unsigned integer, and back: for doubles at or above 0 the patterns run in the
 *  doubles' order, adjacent doubles a pattern apart, the even one ending in 0. Pure. */

import { unitsOf, UNIT_EXPONENT } from "./exactRational";

const DOUBLE_BYTES = 8;
// The largest double is 2^1024 − 2^971; from 2^970 above it, halfway to 2^1024, a value rounds to infinity.
const HALF_TOP_STEP_EXPONENT = 970;
/** Where rounding to a double overflows, in units of 2^−1074: a value at or past it is infinite. */
export const OVERFLOW_UNITS = unitsOf(Number.MAX_VALUE) + (1n << BigInt(HALF_TOP_STEP_EXPONENT + UNIT_EXPONENT));

export function bitsOf(value: number): bigint {
  const view = new DataView(new ArrayBuffer(DOUBLE_BYTES));
  view.setFloat64(0, value);
  return view.getBigUint64(0);
}

export function fromBits(bits: bigint): number {
  const view = new DataView(new ArrayBuffer(DOUBLE_BYTES));
  view.setBigUint64(0, bits);
  return view.getFloat64(0);
}

export const isEvenDouble = (value: number): boolean => bitsOf(value) % 2n === 0n;
