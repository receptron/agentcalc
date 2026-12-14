/**
 * Powers and Γ as scaled numbers (mantissa × 2^exponent), for series whose first term is a power over a Γ far past
 * a double's range. A power is taken in whole chunks each inside the range, so its error grows with the number of
 * chunks (its size in binary digits over a thousand) rather than with its logarithm, as exp(p·ln b − ln Γ) would.
 * Pure.
 */

import { ddMultiply, ddOf, twoSum, type DoubleDouble } from "./double-double-math";
import { gammaAccurate, isNonPositiveInteger, sinPi } from "./gamma-real-math";
import { normalised, scaledExpOfNegative, timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
import { stirlingCorrection } from "./special-functions";
import { digamma } from "./tinyShapeBeta";

// Each chunk of a power stays below 2^CHUNK_BITS, well inside the range.
const CHUNK_BITS = 1000;
// A base this many binary digits from 1 or more is split into its mantissa and exponent: a whole chunk of it would not fit.
const SPLIT_PAST_BITS = CHUNK_BITS / 2;
// Γ is a plain double up to here (Cephes' MAXGAM, less a margin); past it, Stirling's form on scaled numbers.
const PLAIN_GAMMA_BELOW = 170;
const SQRT_TWO_PI = Math.sqrt(2 * Math.PI);
const HALF = 0.5;

const ONE: ScaledNumber = { mantissa: 1, exponent: 0 };

/** a·b, each brought near 1 first so that the product of the mantissas cannot leave the range. */
export function scaledProduct(a: ScaledNumber, b: ScaledNumber): ScaledNumber {
  const [left, right] = [normalised(a), normalised(b)];
  return normalised({ mantissa: left.mantissa * right.mantissa, exponent: left.exponent + right.exponent });
}

/** a/b, likewise. */
export function scaledQuotient(a: ScaledNumber, b: ScaledNumber): ScaledNumber {
  const [top, bottom] = [normalised(a), normalised(b)];
  return normalised({ mantissa: top.mantissa / bottom.mantissa, exponent: top.exponent - bottom.exponent });
}

/** a^n for a whole n ≥ 0, by squaring. */
function wholePower(a: ScaledNumber, n: number): ScaledNumber {
  const state = { result: ONE, square: a, left: n };
  while (state.left > 0) {
    if (state.left % 2 === 1) state.result = scaledProduct(state.result, state.square);
    state.square = scaledProduct(state.square, state.square);
    state.left = Math.floor(state.left / 2);
  }
  return state.result;
}

/** x > 0 exactly as m·2^e with m in [1, 2) (a rounding of log2 off at a power of two). */
export function binaryParts(x: number): ScaledNumber {
  const exponent = Math.floor(Math.log2(x));
  return { mantissa: timesPowerOfTwo(x, -exponent), exponent };
}

/** base^power for base > 0: power = m·c + r with c a whole chunk, m whole and r = power − m·c exact. */
export function scaledPow(base: number, power: number): ScaledNumber {
  const direct = Math.pow(base, power);
  if (direct !== 0 && Number.isFinite(direct) && Math.abs(Math.log2(direct)) < CHUNK_BITS) return { mantissa: direct, exponent: 0 };
  if (Math.abs(Math.log2(base)) > SPLIT_PAST_BITS) return scaledPowOfScaled(binaryParts(base), ddOf(power));
  const chunk = Math.max(1, Math.floor(CHUNK_BITS / Math.abs(Math.log2(base))));
  const whole = Math.trunc(power / chunk);
  const rest = power - whole * chunk;
  const chunkPower = { mantissa: Math.pow(base, Math.sign(whole) * chunk), exponent: 0 };
  return scaledProduct(wholePower(chunkPower, Math.abs(whole)), { mantissa: Math.pow(base, rest), exponent: 0 });
}

/** Γ(b) for b > 0: the double itself below PLAIN_GAMMA_BELOW, else √(2π)·b^(b−½)·e^(−b)·e^(correction). */
function scaledGammaPositive(b: number): ScaledNumber {
  if (b < PLAIN_GAMMA_BELOW) return { mantissa: gammaAccurate(b), exponent: 0 };
  const power = scaledProduct(scaledPow(b, b - HALF), scaledExpOfNegative(b));
  return scaledProduct(power, { mantissa: SQRT_TWO_PI * Math.exp(stirlingCorrection(b)), exponent: 0 });
}

/** base^(p.hi + p.lo) for an exponent carried as a pair, the low part by its first-order factor 1 + p.lo·ln base. */
export function scaledPowOfPair(base: number, power: DoubleDouble): ScaledNumber {
  return scaledProduct(scaledPow(base, power.hi), { mantissa: 1 + power.lo * Math.log(base), exponent: 0 });
}

/** (m·2^e)^power for a scaled base: m^power times 2^(e·power), e·power formed as a pair so its fraction keeps its digits. */
export function scaledPowOfScaled(base: ScaledNumber, power: DoubleDouble): ScaledNumber {
  const { mantissa, exponent } = normalised(base);
  if (exponent === 0) return scaledPowOfPair(mantissa, power);
  const bits = ddMultiply(ddOf(exponent), power);
  const whole = Math.floor(bits.hi);
  return scaledProduct(scaledPowOfPair(mantissa, power), { mantissa: 2 ** (bits.hi - whole + bits.lo), exponent: whole });
}

/** 1/Γ(b.hi + b.lo) for an argument carried as a pair, the low part by its first-order factor 1 − b.lo·ψ(b.hi). STRUVE's
 *  pairs (v plus a half-integer, |v| ≤ 250) are exact wherever they are negative, so there b.lo is 0 and no pole is near. */
export function scaledReciprocalGammaOfPair(b: DoubleDouble): ScaledNumber {
  if (b.lo !== 0 && isNonPositiveInteger(b.hi)) return reciprocalGammaBesidePole(-b.hi, b.lo);
  const plain = scaledReciprocalGamma(b.hi);
  return b.lo === 0 ? plain : scaledProduct(plain, { mantissa: 1 - b.lo * digamma(b.hi), exponent: 0 });
}

/** 1/Γ(−n + ε) to second order in ε: (−1)^n·n!·ε·(1 − ε·ψ(n + 1)), by the recurrence Γ(ε − n) = Γ(1 + ε)/((ε − n)⋯(ε − 1)ε) (DLMF 5.5.1). */
function reciprocalGammaBesidePole(n: number, offset: number): ScaledNumber {
  const sign = n % 2 === 0 ? 1 : -1;
  return scaledProduct(scaledGammaPositive(n + 1), { mantissa: sign * offset * (1 - offset * digamma(n + 1)), exponent: 0 });
}

/** 1/Γ(b) over the real line: 0 at a pole, and by reflection 1/Γ(b) = sin(πb)·Γ(1 − b)/π below 0. */
export function scaledReciprocalGamma(b: number): ScaledNumber {
  if (isNonPositiveInteger(b)) return { mantissa: 0, exponent: 0 };
  if (b > 0 && b < 1) return scaledProduct({ mantissa: b, exponent: 0 }, scaledQuotient(ONE, scaledGammaPositive(1 + b)));
  if (b > 0) return scaledQuotient(ONE, scaledGammaPositive(b));
  const [reflected, roundedAway] = twoSum(1, -b);
  const gamma = scaledProduct(scaledGammaPositive(reflected), { mantissa: 1 + roundedAway * digamma(reflected), exponent: 0 });
  return scaledProduct(gamma, { mantissa: sinPi(b) / Math.PI, exponent: 0 });
}
