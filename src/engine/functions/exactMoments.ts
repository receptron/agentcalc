/**
 * A sample's mean and the standard error of that mean from exact integer arithmetic. Every double is a
 * whole number of units of 2^−1074, the smallest number, so the sums of the values and of their squares
 * are exact BigInts: the mean is the one double nearest their quotient (ties to even, subnormal answers
 * included), and the error, √((n·Σu² − (Σu)²) / (n²(n − 1))) units, is kept as a value and a binary
 * exponent apart, so that it neither overflows nor underflows. Pure.
 */

// A double is an integer count of 2^−UNIT_EXPONENT.
const UNIT_EXPONENT = 1074;
const MANTISSA_BITS = 52;
const EXPONENT_MASK = 0x7ff;
const HIGH_FRACTION_MASK = 0xfffff;
const WORD_BITS = 32;
const DOUBLE_BYTES = 8;
const LOW_WORD_OFFSET = 4;
// The bits of a quotient taken before its square root: twice a double's, so the root rounds once more at most.
const ROOT_BITS = 106;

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

const bitLength = (value: bigint): number => (value === 0n ? 0 : value.toString(2).length);

/** ⌊log2(numerator / denominator)⌋ for positive integers. */
function floorLog2(numerator: bigint, denominator: bigint): number {
  const guess = bitLength(numerator) - bitLength(denominator);
  const power = guess >= 0 ? denominator << BigInt(guess) : denominator >> BigInt(-guess);
  const reached = guess >= 0 ? numerator >= power : numerator << BigInt(-guess) >= denominator;
  return reached ? guess : guess - 1;
}

/** numerator / denominator rounded to a whole number, ties to even. */
function roundedDivision(numerator: bigint, denominator: bigint): bigint {
  const [quotient, twice] = [numerator / denominator, 2n * (numerator % denominator)];
  const roundsUp = twice > denominator || (twice === denominator && quotient % 2n === 1n);
  return roundsUp ? quotient + 1n : quotient;
}

/** The double nearest numerator / denominator units (denominator > 0): rounded once, to the spacing of
 *  doubles at its size, which is one unit below 2^−1021. */
export function nearestOfUnits(numerator: bigint, denominator: bigint): number {
  if (numerator === 0n) return 0;
  const magnitude = numerator < 0n ? -numerator : numerator;
  const spacing = Math.max(0, floorLog2(magnitude, denominator) - MANTISSA_BITS);
  const steps = roundedDivision(magnitude, denominator << BigInt(spacing));
  const nearest = Number(steps) * 2 ** (spacing - UNIT_EXPONENT);
  return numerator < 0n ? -nearest : nearest;
}

/** √(numerator / denominator) as scaled × 2^exponent, both parts finite for any positive integers. */
function rootOfQuotient(numerator: bigint, denominator: bigint): { scaled: number; exponent: number } {
  const shift = ROOT_BITS - (bitLength(numerator) - bitLength(denominator));
  const even = shift - (shift % 2);
  const quotient = even >= 0 ? (numerator << BigInt(even)) / denominator : numerator / (denominator << BigInt(-even));
  return { scaled: Math.sqrt(Number(quotient)), exponent: -even / 2 };
}

export interface ExactMoments {
  mean: number;
  /** The standard error of the mean is scaledError × 2^exponent. */
  scaledError: number;
  exponent: number;
}

/** The mean and its standard error (sample variance over n) of two or more values. */
export function exactMoments(values: readonly number[]): ExactMoments {
  const units = values.map(unitsOf);
  const count = BigInt(values.length);
  const sum = units.reduce((total, unit) => total + unit, 0n);
  const spread = count * units.reduce((total, unit) => total + unit * unit, 0n) - sum * sum;
  const mean = nearestOfUnits(sum, count);
  if (spread === 0n) return { mean, scaledError: 0, exponent: 0 };
  const { scaled, exponent } = rootOfQuotient(spread, count * count * (count - 1n));
  return { mean, scaledError: scaled, exponent: exponent - UNIT_EXPONENT };
}
