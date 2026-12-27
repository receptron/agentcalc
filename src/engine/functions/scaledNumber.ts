/**
 * A number as mantissa × 2^exponent, for products and recurrences whose steps pass the largest or
 * smallest number though their answer does not. Scaling by a power of two is exact within the normal doubles, so carrying the
 * exponent apart costs no digits, where going through a logarithm and back would. Pure.
 */

export interface ScaledNumber {
  readonly mantissa: number;
  readonly exponent: number;
}

// The mantissa is kept between 2^−KEEP_WITHIN and 2^KEEP_WITHIN.
const KEEP_WITHIN = 500;
// Past 2^PAST_LARGEST a number is infinite and below 2^BELOW_SMALLEST it is 0 (the smallest is
// 2^−1074), so an exponent outside them is answered at once, never stepped through.
const PAST_LARGEST = 1025;
const BELOW_SMALLEST = -1076;
// The largest power of two applied in one multiplication, well inside the number range.
const LARGEST_STEP = 1000;
// 2^SMALLEST_POWER is the smallest number and 2^LARGEST_POWER the largest power of two.
const SMALLEST_POWER = -1074;
const LARGEST_POWER = 1023;
// fdlibm's split of ln 2: the high part has trailing zero bits, so q·LN2_HIGH is exact.
const LN2_HIGH = 0.6931471803691238;
const LN2_LOW = 1.9082149292705877e-10;

/** `value` × 2^`exponent` for an answer that is a normal number, in steps that are each exact. */
function steppedExactly(value: number, exponent: number): number {
  const steps = Math.floor(Math.abs(exponent) / LARGEST_STEP);
  const stepFactor = 2 ** (Math.sign(exponent) * LARGEST_STEP);
  const stepped = Array.from({ length: steps }).reduce<number>((product) => product * stepFactor, value);
  return stepped * 2 ** (exponent - Math.sign(exponent) * steps * LARGEST_STEP);
}

/** `value` × 2^`exponent`, rounded once: `value` is first brought exactly to near 1, so only the last
 *  multiplication can round, where stepping down through the subnormal numbers would round twice. */
export function timesPowerOfTwo(value: number, exponent: number): number {
  if (value === 0 || !Number.isFinite(value)) return value;
  const binaryExponent = Math.log2(Math.abs(value)) + exponent;
  if (binaryExponent > PAST_LARGEST) return value * Number.POSITIVE_INFINITY;
  if (binaryExponent < BELOW_SMALLEST) return value < 0 ? -0 : 0;
  const last = Math.min(Math.max(Math.floor(binaryExponent), SMALLEST_POWER), LARGEST_POWER);
  return steppedExactly(value, exponent - last) * 2 ** last;
}

/** `scaled` with its mantissa brought back between 2^−KEEP_WITHIN and 2^KEEP_WITHIN. */
export function normalised(scaled: ScaledNumber): ScaledNumber {
  const { mantissa, exponent } = scaled;
  if (mantissa === 0 || !Number.isFinite(mantissa)) return scaled;
  const shift = Math.floor(Math.log2(Math.abs(mantissa)));
  if (Math.abs(shift) <= KEEP_WITHIN) return scaled;
  return { mantissa: timesPowerOfTwo(mantissa, -shift), exponent: exponent + shift };
}

/** Whether a bound on `value`'s absolute error is finite and at most `limit` times its size; an exact 0 passes. */
export function isWithinRelativeLimit(value: ScaledNumber, uncertainty: ScaledNumber, limit: number): boolean {
  if (!Number.isFinite(value.mantissa) || !Number.isFinite(uncertainty.mantissa)) return false;
  if (uncertainty.mantissa === 0) return true;
  if (value.mantissa === 0) return false;
  return timesPowerOfTwo(uncertainty.mantissa / Math.abs(value.mantissa), uncertainty.exponent - value.exponent) <= limit;
}

/** The scaled number as a plain one. */
export const plainValue = (scaled: ScaledNumber): number => timesPowerOfTwo(scaled.mantissa, scaled.exponent);

// q·LN2_HIGH is exact while q is below 2^21. Past that e^(−x) is below 2^(−2^21), which no
// mantissa a caller carries brings back into the number range, so it is 0.
const EXACT_STEPS_BELOW = 2 ** 21;

/** e^(−x) for x ≥ 0 as a scaled number: x = q·ln 2 + r with ln 2 split in two (as fdlibm does), so
 *  q·ln 2 is formed exactly and e^(−x) = 2^(−q)·e^(−r) never underflows on the way. */
export function scaledExpOfNegative(x: number): ScaledNumber {
  const q = Math.round(x / Math.LN2);
  if (!(q < EXACT_STEPS_BELOW)) return { mantissa: 0, exponent: 0 };
  const r = x - q * LN2_HIGH - q * LN2_LOW;
  return { mantissa: Math.exp(-r), exponent: -q };
}
