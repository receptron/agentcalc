import { timesPowerOfTwo } from "./scaledNumber";

// A value past the largest number by at most this fraction is taken as within it: a solve's rounding, not an overflow.
const OVERFLOW_ROUNDING = 2 ** -46;

/** `scaled`·2^exponent; past the largest number by no more than a solve's rounding, it is the largest (signed). */
export function saturatedPowerOfTwo(scaled: number, exponent: number): number {
  const value = timesPowerOfTwo(scaled, exponent);
  if (Number.isFinite(value) || !Number.isFinite(scaled)) return value;
  return Math.abs(scaled) <= timesPowerOfTwo(Number.MAX_VALUE, -exponent) * (1 + OVERFLOW_ROUNDING) ? Math.sign(scaled) * Number.MAX_VALUE : value;
}
