/**
 * Exact rationals over BigInt, and the double nearest one of them or its square root, rounded once (ties
 * to even, subnormal answers and overflow to infinity included, as IEEE 754 rounds). A double is a whole
 * number of units of 2^−1074, so sums and products of doubles are exact here. Pure.
 */

/** numerator / denominator, the denominator positive. */
export interface Rational {
  numerator: bigint;
  denominator: bigint;
}

// A double is an integer count of 2^−UNIT_EXPONENT; its significand has MANTISSA_BITS bits after the point.
export const UNIT_EXPONENT = 1074;
const MANTISSA_BITS = 52;
const EXPONENT_MASK = 0x7ff;
const HIGH_FRACTION_MASK = 0xfffff;
const WORD_BITS = 32;
const DOUBLE_BYTES = 8;
const LOW_WORD_OFFSET = 4;

/** `value` as a whole number of units of 2^−1074, exactly. */
export function unitsOf(value: number): bigint {
  const view = new DataView(new ArrayBuffer(DOUBLE_BYTES));
  view.setFloat64(0, value);
  const high = view.getUint32(0);
  const biased = (high >>> (MANTISSA_BITS - WORD_BITS)) & EXPONENT_MASK;
  const fraction = (BigInt(high & HIGH_FRACTION_MASK) << BigInt(WORD_BITS)) | BigInt(view.getUint32(LOW_WORD_OFFSET));
  const magnitude = biased === 0 ? fraction : (fraction | (1n << BigInt(MANTISSA_BITS))) << BigInt(biased - 1);
  return value < 0 ? -magnitude : magnitude;
}

export const ratio = (numerator: bigint, denominator: bigint): Rational => ({ numerator, denominator });
export const plus = (a: Rational, b: Rational): Rational => ratio(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator);
export const times = (a: Rational, b: Rational): Rational => ratio(a.numerator * b.numerator, a.denominator * b.denominator);
/** a / b for b ≠ 0, the denominator kept positive. */
export const over = (a: Rational, b: Rational): Rational =>
  b.numerator < 0n ? ratio(-a.numerator * b.denominator, a.denominator * -b.numerator) : ratio(a.numerator * b.denominator, a.denominator * b.numerator);

const bitLength = (value: bigint): number => (value === 0n ? 0 : value.toString(2).length);
const shifted = (value: bigint, by: number): bigint => (by >= 0 ? value << BigInt(by) : value >> BigInt(-by));

/** ⌊log2(numerator / denominator)⌋ for positive integers. */
function floorLog2(numerator: bigint, denominator: bigint): number {
  const guess = bitLength(numerator) - bitLength(denominator);
  const reached = guess >= 0 ? numerator >= denominator << BigInt(guess) : numerator << BigInt(-guess) >= denominator;
  return reached ? guess : guess - 1;
}

/** The power of two the doubles near 2^exponent units of 2^−unitExponent are spaced by, in those units. */
const spacingAt = (exponent: number, unitExponent: number): number => Math.max(exponent - MANTISSA_BITS, unitExponent - UNIT_EXPONENT);

/** steps × 2^spacing units of 2^−unitExponent as a double: exact, or infinite past the largest number. */
const fromSteps = (steps: bigint, spacing: number, unitExponent: number): number => Number(steps) * 2 ** (spacing - unitExponent);

/** numerator / denominator rounded to a whole number, ties to even. */
function roundedDivision(numerator: bigint, denominator: bigint): bigint {
  const [quotient, twice] = [numerator / denominator, 2n * (numerator % denominator)];
  const roundsUp = twice > denominator || (twice === denominator && quotient % 2n === 1n);
  return roundsUp ? quotient + 1n : quotient;
}

/** The double nearest `value` units of 2^−unitExponent. */
export function nearestOf({ numerator, denominator }: Rational, unitExponent: number): number {
  if (numerator === 0n) return 0;
  const magnitude = numerator < 0n ? -numerator : numerator;
  const spacing = spacingAt(floorLog2(magnitude, denominator), unitExponent);
  const steps = roundedDivision(shifted(magnitude, -Math.min(0, spacing)), shifted(denominator, Math.max(0, spacing)));
  const nearest = fromSteps(steps, spacing, unitExponent);
  return numerator < 0n ? -nearest : nearest;
}

/** ⌊√value⌋ for a non-negative integer, by Newton's steps down from above. */
export function integerRoot(value: bigint): bigint {
  if (value < 2n) return value;
  const step = (guess: bigint): bigint => {
    const next = (guess + value / guess) >> 1n;
    return next >= guess ? guess : step(next);
  };
  return step(1n << BigInt(Math.ceil(bitLength(value) / 2)));
}

/** The double nearest √value units of 2^−unitExponent, value ≥ 0: ⌊2√Y⌋ of the value Y in steps of the
 *  spacing tells the half the root lies in, and whether it is exactly halfway. */
export function nearestRootOf({ numerator, denominator }: Rational, unitExponent: number): number {
  if (numerator === 0n) return 0;
  const spacing = spacingAt(Math.floor(floorLog2(numerator, denominator) / 2), unitExponent);
  const [top, bottom] = [shifted(numerator, Math.max(0, 2 - 2 * spacing)), shifted(denominator, Math.max(0, 2 * spacing - 2))];
  const doubled = integerRoot(top / bottom);
  const [steps, upper] = [doubled >> 1n, doubled % 2n === 1n];
  const halfway = upper && doubled * doubled * bottom === top;
  const roundsUp = upper && (!halfway || steps % 2n === 1n);
  return fromSteps(roundsUp ? steps + 1n : steps, spacing, unitExponent);
}
