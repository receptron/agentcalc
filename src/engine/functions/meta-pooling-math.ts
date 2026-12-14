/**
 * Inverse-variance pooling as statsmodels' combine_effects: the weighted mean of the effects and its standard
 * error, Cochran's Q, and the between-study variance τ² by DerSimonian-Laird or Paule-Mandel. Every variance
 * is finite and above 0.
 *
 * Effects, variances and τ² are taken exactly, in units of 2^−1074, and every sum over the weights
 * 1/(v + τ²) is an exact fraction, each value rounded to a double once: no study is lost to cancellation,
 * underflow or overflow, and PM's equation has the sign it truly has.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import { brentRoot } from "./brent-math";
import { nearestOf, over, plus, ratio, times, unitsOf, UNIT_EXPONENT, type Rational } from "./exactRational";
import { inverseSums, nearestQuotients, scaledBy } from "./inverse-sums-math";
import type { Read } from "./table-args";

const UNIT_SHIFT = BigInt(UNIT_EXPONENT);
const PERCENT = 100n;
const ZERO = ratio(0n, 1n);
// PM's root is searched for first among the powers of two from the least to past the largest double, galloping
// out from the largest variance's: where τ² is far from the variances, every exact weight is far longer.
const LEAST_EXPONENT = -1074;
const PAST_LARGEST_EXPONENT = 1024;
// Brent stops once its bracket is two adjacent doubles, down to the subnormal ones; the root is then rounded.
const ROOT_TOLERANCE = 2 * Number.MIN_VALUE;
const DOUBLE_BYTES = 8;
// DL's τ² is pooled at carried to this many significant binary digits, 64 more than a double's: its exact
// fraction has a denominator as long as all the weights' together, which would make every weight as long.
const POOLED_TAU2_BITS = 117n;

/** The studies as whole numbers of 2^−1074. */
export interface ExactStudies {
  effects: readonly bigint[];
  variances: readonly bigint[];
}

export const exactStudies = (effects: readonly number[], variances: readonly number[]): ExactStudies => ({
  effects: effects.map(unitsOf),
  variances: variances.map(unitsOf),
});

export interface Pooled {
  /** The weighted mean, exactly, in units of 2^−1074. */
  mean: Rational;
  /** Its variance 1/Σw, exactly, in units of 2^−2148, so its root is in units of 2^−1074. */
  meanVariance: Rational;
  /** Each study's share of the weights, adding to 1. */
  shares: number[];
}

/** With τ² = p/q units, each weight is q·2^1074/dᵢ, dᵢ = Vᵢ·q + p; the sums are Σ1/dᵢ, ΣEᵢ/dᵢ and ΣEᵢ²/dᵢ. */
interface Sums {
  scale: bigint;
  denominators: bigint[];
  exponent: bigint;
  denominator: bigint;
  one: bigint;
  first: bigint;
  second: bigint;
}

const freedomOf = (studies: ExactStudies): bigint => BigInt(studies.effects.length - 1);

function sumsAt({ effects, variances }: ExactStudies, tau2: Rational): Sums {
  const denominators = variances.map((variance) => variance * tau2.denominator + tau2.numerator);
  const sums = inverseSums(denominators, (index) => {
    const effect = effects[index] ?? 0n;
    return [1n, effect, effect * effect];
  });
  const [one = 0n, first = 0n, second = 0n] = sums.numerators;
  return { scale: tau2.denominator, denominators, exponent: sums.exponent, denominator: sums.denominator, one, first, second };
}

/** The weighted mean of the effects with weights 1/(vᵢ + τ²), its variance 1/Σw, and the shares. */
export function pooledAt(studies: ExactStudies, tau2: Rational): Pooled {
  const { scale, denominators, exponent, denominator, one, first } = sumsAt(studies, tau2);
  // A share is (1/dᵢ)/Σ1/d; 1/Σw is 2^−1074·Σ… inverted, taken in units of 2^−2148.
  return {
    mean: ratio(first, one),
    meanVariance: scaledBy(denominator, scale * one, UNIT_SHIFT - exponent),
    shares: nearestQuotients(scaledBy(denominator, one, -exponent), denominators),
  };
}

/** Cochran's Q with weights 1/(vᵢ + τ²), Σw·e² − (Σw·e)²/Σw, in units of 2^−1074. */
export function cochranQ(studies: ExactStudies, tau2: Rational): Rational {
  const { scale, exponent, denominator, one, first, second } = sumsAt(studies, tau2);
  return scaledBy(scale * (second * one - first * first), denominator * one, exponent);
}

/** Q − (k − 1), in units of 2^−1074. */
const excessOf = (studies: ExactStudies, q: Rational): Rational => ratio(q.numerator - ((freedomOf(studies) * q.denominator) << UNIT_SHIFT), q.denominator);

/** I² = (Q − (k − 1))/Q in percent, 0 when Q is at most k − 1. */
export function iSquared(studies: ExactStudies, q: Rational): number {
  const excess = excessOf(studies, q);
  return excess.numerator <= 0n ? 0 : nearestOf(ratio((excess.numerator * PERCENT) << UNIT_SHIFT, q.numerator), UNIT_EXPONENT);
}

/** DerSimonian-Laird: (Q − (k − 1))/(Σw − Σw²/Σw), 0 below 0, in units of 2^−1074. With s₁ = Σ1/Vᵢ and
 *  s₂ = Σ1/Vᵢ², Σw − Σw²/Σw is 2^1074·(s₁² − s₂)/s₁. */
export function dlTau2(studies: ExactStudies, q: Rational): Rational {
  const excess = excessOf(studies, q);
  if (excess.numerator <= 0n) return ZERO;
  const { exponent, denominator, one } = sumsAt(studies, ZERO);
  const squares = inverseSums(
    studies.variances.map((variance) => variance * variance),
    () => [1n],
  );
  const first = scaledBy(one, denominator, exponent);
  const second = scaledBy(squares.numerators[0] ?? 0n, squares.denominator, squares.exponent);
  const spread = plus(times(first, first), ratio(-second.numerator, second.denominator));
  return over(times(excess, first), times(ratio(1n << UNIT_SHIFT, 1n), spread));
}

/** τ² (units of 2^−1074, at least 0) rounded to POOLED_TAU2_BITS significant binary digits, as a fraction
 *  over a power of two. */
export function finerTau2(tau2: Rational): Rational {
  if (tau2.numerator === 0n) return ZERO;
  const digits = BigInt(tau2.numerator.toString(2).length - tau2.denominator.toString(2).length);
  const shift = POOLED_TAU2_BITS - digits;
  const [top, bottom] = shift >= 0n ? [tau2.numerator << shift, tau2.denominator] : [tau2.numerator, tau2.denominator << -shift];
  const rounded = (2n * top + bottom) / (2n * bottom);
  return shift >= 0n ? ratio(rounded, 1n << shift) : ratio(rounded << -shift, 1n);
}

/** PM's estimating equation at τ² (units of 2^−1074), Q with every variance raised by τ² less k − 1. */
const excessAt = (studies: ExactStudies, tau2: Rational): Rational => excessOf(studies, cochranQ(studies, tau2));
const signOf = (value: Rational): number => Number(value.numerator > 0n) - Number(value.numerator < 0n);

/** The equation at a double τ², held within the largest double so Brent's steps stay finite. It falls as τ²
 *  grows. A value that underflows to 0 lies next to the root, where the exact signs then settle it. */
const doubleExcess =
  (studies: ExactStudies) =>
  (tau2: number): number => {
    const value = nearestOf(excessAt(studies, ratio(unitsOf(tau2), 1n)), UNIT_EXPONENT);
    return Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, value));
  };

const powerAt = (exponent: number): number => Math.min(2 ** exponent, Number.MAX_VALUE);

/** Between exponents low and high, the equation above 0 at the first and not at the second, the two adjacent
 *  ones where it changes sign. */
function searchBetween(excess: (tau2: number) => number, low: number, high: number): [number, number] {
  if (high - low <= 1) return [powerAt(low), powerAt(high)];
  const middle = Math.floor((low + high) / 2);
  return excess(powerAt(middle)) > 0 ? searchBetween(excess, middle, high) : searchBetween(excess, low, middle);
}

/** Up from an exponent where the equation is above 0, by steps that double; undefined when it is still above 0
 *  at the largest double. */
function gallopUp(excess: (tau2: number) => number, low: number, step: number): [number, number] | undefined {
  const high = Math.min(low + step, PAST_LARGEST_EXPONENT);
  if (excess(powerAt(high)) > 0) return high === PAST_LARGEST_EXPONENT ? undefined : gallopUp(excess, high, 2 * step);
  return searchBetween(excess, low, high);
}

/** Down from an exponent where the equation is not above 0, by steps that double; 0 and the least double when
 *  it is not above 0 even there (it is above 0 at 0). */
function gallopDown(excess: (tau2: number) => number, high: number, step: number): [number, number] {
  const low = Math.max(high - step, LEAST_EXPONENT);
  if (excess(powerAt(low)) > 0) return searchBetween(excess, low, high);
  return low === LEAST_EXPONENT ? [0, powerAt(LEAST_EXPONENT)] : gallopDown(excess, low, 2 * step);
}

/** Two points a factor of 2 apart (or 0 and the least double, or the largest power of two and the largest
 *  double) with the equation above 0 at the first and not at the second, found among the powers of two from
 *  `start`: Brent then never faces a bracket whose root sits in a sliver of it. Undefined past the largest double. */
function powerBracket(excess: (tau2: number) => number, start: number): [number, number] | undefined {
  const first = Math.max(LEAST_EXPONENT, Math.min(start, PAST_LARGEST_EXPONENT - 1));
  return excess(powerAt(first)) > 0 ? gallopUp(excess, first, 1) : gallopDown(excess, first, 1);
}

function bitsOf(value: number): bigint {
  const view = new DataView(new ArrayBuffer(DOUBLE_BYTES));
  view.setFloat64(0, value);
  return view.getBigUint64(0);
}

function fromBits(bits: bigint): number {
  const view = new DataView(new ArrayBuffer(DOUBLE_BYTES));
  view.setBigUint64(0, bits);
  return view.getFloat64(0);
}

const midpointOf = (low: number, high: number): Rational => ratio(unitsOf(low) + unitsOf(high), 2n);
const isEven = (value: number): boolean => bitsOf(value) % 2n === 0n;

/** The double nearest the root, from a guess a few doubles off it: the equation falls, so its exact sign at
 *  the midpoint to a neighbour says which side of the midpoint the root is on (on it, ties to even). */
function nearestRoot(signAt: (tau2: Rational) => number, guess: number): number {
  const up = fromBits(bitsOf(guess) + 1n);
  const upward = up <= Number.MAX_VALUE ? signAt(midpointOf(guess, up)) : -1;
  if (upward > 0 || (upward === 0 && !isEven(guess))) return upward > 0 ? nearestRoot(signAt, up) : up;
  if (guess === 0) return guess;
  const down = fromBits(bitsOf(guess) - 1n);
  const downward = signAt(midpointOf(down, guess));
  if (downward < 0 || (downward === 0 && !isEven(guess))) return downward < 0 ? nearestRoot(signAt, down) : down;
  return guess;
}

/** Paule-Mandel: the double nearest the τ² at which Q with the variances raised by it is k − 1, or 0 when Q
 *  is at most k − 1 already, where combine_effects stops within atol 1e-5 of the equation's value. #NUM!
 *  when the root is past the largest double: the equation is still above 0 there. */
export function pmTau2(studies: ExactStudies): Read<number> {
  const signAt = (tau2: Rational): number => signOf(excessAt(studies, tau2));
  if (signAt(ZERO) <= 0) return 0;
  const excess = doubleExcess(studies);
  const largest = studies.variances.reduce((most, variance) => (variance > most ? variance : most), 0n);
  const bracket = powerBracket(excess, largest.toString(2).length - 1 - UNIT_EXPONENT);
  if (bracket === undefined) return NUM_ERROR;
  const guess = brentRoot(excess, bracket[0], bracket[1], ROOT_TOLERANCE);
  return typeof guess === "number" ? nearestRoot(signAt, guess) : guess;
}
