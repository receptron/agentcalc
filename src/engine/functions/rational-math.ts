/**
 * RATIONAL's rule: the fraction nearest a double with a denominator at most a bound, as Python's
 * Fraction(x).limit_denominator(max_denominator) answers it, exact in BigInt. Pure.
 */

export interface Fraction {
  numerator: bigint;
  denominator: bigint;
}

const MANTISSA_BITS = 52n;
const EXPONENT_MASK = 0x7ffn;
const EXPONENT_BIAS = 1075n;
const HIDDEN_BIT = 1n << MANTISSA_BITS;
const MANTISSA_MASK = HIDDEN_BIT - 1n;

/** The exact value of a finite double as mantissa · 2^exponent, as float.as_integer_ratio reads it. */
function binaryParts(x: number): { mantissa: bigint; exponent: bigint } {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, Math.abs(x));
  const bits = view.getBigUint64(0);
  const biased = (bits >> MANTISSA_BITS) & EXPONENT_MASK;
  const fraction = bits & MANTISSA_MASK;
  const mantissa = biased === 0n ? fraction : fraction | HIDDEN_BIT;
  return { mantissa: x < 0 ? -mantissa : mantissa, exponent: (biased === 0n ? 1n : biased) - EXPONENT_BIAS };
}

/** The double x as a fraction in lowest terms. */
export function exactFraction(x: number): Fraction {
  const { mantissa, exponent } = binaryParts(x);
  if (mantissa === 0n) return { numerator: 0n, denominator: 1n };
  if (exponent >= 0n) return { numerator: mantissa << exponent, denominator: 1n };
  const state = { numerator: mantissa, shift: -exponent };
  while (state.shift > 0n && (state.numerator & 1n) === 0n) [state.numerator, state.shift] = [state.numerator >> 1n, state.shift - 1n];
  return { numerator: state.numerator, denominator: 1n << state.shift };
}

/** ⌊a / b⌋ for b > 0, as Python's //. */
const floorDivide = (a: bigint, b: bigint): bigint => {
  const quotient = a / b;
  return quotient * b > a ? quotient - 1n : quotient;
};

/** Fraction.limit_denominator: the continued fraction's convergents up to the bound, then the nearer of
 *  the last convergent and the best semiconvergent. */
export function limitDenominator(value: Fraction, maxDenominator: bigint): Fraction {
  if (value.denominator <= maxDenominator) return value;
  const state = { p0: 0n, q0: 1n, p1: 1n, q1: 0n, n: value.numerator, d: value.denominator };
  for (;;) {
    const a = floorDivide(state.n, state.d);
    const q2 = state.q0 + a * state.q1;
    if (q2 > maxDenominator) break;
    [state.p0, state.q0, state.p1, state.q1] = [state.p1, state.q1, state.p0 + a * state.p1, q2];
    [state.n, state.d] = [state.d, state.n - a * state.d];
  }
  const k = floorDivide(maxDenominator - state.q0, state.q1);
  if (2n * state.d * (state.q0 + k * state.q1) <= value.denominator) return { numerator: state.p1, denominator: state.q1 };
  return { numerator: state.p0 + k * state.p1, denominator: state.q0 + k * state.q1 };
}

/** As str(Fraction): "355/113", or "3" for a whole number. */
export const fractionText = (fraction: Fraction): string =>
  fraction.denominator === 1n ? String(fraction.numerator) : `${String(fraction.numerator)}/${String(fraction.denominator)}`;
