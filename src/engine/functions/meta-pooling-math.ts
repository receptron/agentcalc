/**
 * Inverse-variance pooling as statsmodels' combine_effects: the weighted mean of the effects and its standard
 * error, Cochran's Q, and the between-study variance τ² by DerSimonian-Laird or Paule-Mandel. Every variance
 * is finite and above 0.
 *
 * Effects and variances are taken exactly, as whole numbers of 2^−1074, and each weight 1/(v + τ²) as the
 * integer nearest 2^(1074 + WEIGHT_BITS)/(V + T). Sums, the mean, Q and DL's τ² are exact fractions over those
 * weights, each rounded to a double once, so no study is lost to cancellation, underflow or overflow, and PM's
 * equation has the sign it truly has.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import { brentRoot } from "./brent-math";
import { nearestOf, nearestRootOf, ratio, unitsOf, UNIT_EXPONENT, type Rational } from "./exactRational";
import type { Read } from "./table-args";

// A variance near the largest double is about 2^2098 units, so its weight still has 2^(1074 + 1152 − 2098) =
// 2^128 steps: far finer than a double's.
const WEIGHT_BITS = 1152;
const WEIGHT_SCALE = 1n << BigInt(UNIT_EXPONENT + WEIGHT_BITS);
const UNIT_SHIFT = BigInt(UNIT_EXPONENT);
const PERCENT = 100n;
// PM's root is searched for first among the powers of two from the least to past the largest double.
const LEAST_EXPONENT = -1074;
const PAST_LARGEST_EXPONENT = 1024;
// Brent stops once its bracket is two adjacent doubles, down to the subnormal ones.
const ROOT_TOLERANCE = 2 * Number.MIN_VALUE;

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
  mean: number;
  standardError: number;
  /** Each study's share of the weights, adding to 1. */
  shares: number[];
}

interface Sums {
  weights: bigint[];
  /** ΣW, in units of 2^−WEIGHT_BITS. */
  total: bigint;
  /** ΣW·E, in units of 2^−WEIGHT_BITS·2^−1074. */
  weighted: bigint;
}

const roundedQuotient = (numerator: bigint, denominator: bigint): bigint => (2n * numerator + denominator) / (2n * denominator);
const freedomOf = (studies: ExactStudies): bigint => BigInt(studies.effects.length - 1);

/** The weights 1/(vᵢ + τ²) and their sums, τ² in units of 2^−1074. */
function sumsAt({ effects, variances }: ExactStudies, tau2: bigint): Sums {
  const weights = variances.map((variance) => roundedQuotient(WEIGHT_SCALE, variance + tau2));
  const total = weights.reduce((sum, weight) => sum + weight, 0n);
  const weighted = weights.reduce((sum, weight, index) => sum + weight * (effects[index] ?? 0n), 0n);
  return { weights, total, weighted };
}

/** The weighted mean of the effects with weights 1/(vᵢ + τ²), its standard error 1/√Σw, and the shares. */
export function pooledAt(studies: ExactStudies, tau2: bigint): Pooled {
  const { weights, total, weighted } = sumsAt(studies, tau2);
  // 1/Σw is 2^WEIGHT_BITS/total; nearestRootOf takes its value in squared units, 2^−2·1074.
  const inverseTotal = ratio(1n << BigInt(WEIGHT_BITS + 2 * UNIT_EXPONENT), total);
  return {
    mean: nearestOf(ratio(weighted, total), UNIT_EXPONENT),
    standardError: nearestRootOf(inverseTotal, UNIT_EXPONENT),
    shares: weights.map((weight) => nearestOf(ratio(weight << UNIT_SHIFT, total), UNIT_EXPONENT)),
  };
}

/** Cochran's Q with weights 1/(vᵢ + τ²), Σwᵢ(yᵢ − ȳ)² about their exact mean, in units of 2^−1074. */
export function cochranQ(studies: ExactStudies, tau2: bigint): Rational {
  const { weights, total, weighted } = sumsAt(studies, tau2);
  const squares = weights.reduce((sum, weight, index) => sum + weight * ((studies.effects[index] ?? 0n) * total - weighted) ** 2n, 0n);
  return ratio(squares, (total * total) << BigInt(WEIGHT_BITS + UNIT_EXPONENT));
}

/** Q − (k − 1), in units of 2^−1074. */
const excessOf = (studies: ExactStudies, q: Rational): Rational => ratio(q.numerator - ((freedomOf(studies) * q.denominator) << UNIT_SHIFT), q.denominator);

/** I² = (Q − (k − 1))/Q in percent, 0 when Q is at most k − 1. */
export function iSquared(studies: ExactStudies, q: Rational): number {
  const excess = excessOf(studies, q);
  return excess.numerator <= 0n ? 0 : nearestOf(ratio((excess.numerator * PERCENT) << UNIT_SHIFT, q.numerator), UNIT_EXPONENT);
}

/** DerSimonian-Laird: (Q − (k − 1))/(Σw − Σw²/Σw), 0 below 0, in units of 2^−1074. Σw − Σw²/Σw is
 *  (ΣW² − ΣWᵢ²)/ΣW in units of 2^−WEIGHT_BITS, exactly. */
export function dlTau2(studies: ExactStudies, q: Rational): Rational {
  const excess = excessOf(studies, q);
  if (excess.numerator <= 0n) return ratio(0n, 1n);
  const { weights, total } = sumsAt(studies, 0n);
  const squares = weights.reduce((sum, weight) => sum + weight * weight, 0n);
  return ratio((excess.numerator * total) << BigInt(WEIGHT_BITS), excess.denominator * (total * total - squares));
}

/** PM's estimating equation at τ², Q with every variance raised by τ² less k − 1, as a double of its exact sign
 *  (held within the largest double, so Brent's steps stay finite). It falls as τ² grows. */
const pmExcess =
  (studies: ExactStudies) =>
  (tau2: number): number => {
    const value = nearestOf(excessOf(studies, cochranQ(studies, unitsOf(tau2))), UNIT_EXPONENT);
    return Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, value));
  };

/** Two points a factor of 2 apart (or 0 and the least double, or the largest power of two and the largest
 *  double) with the equation above 0 at the first and not at the second, found among the powers of two: Brent
 *  then never faces a bracket whose root sits in a sliver of it. */
function powerBracket(excess: (tau2: number) => number): [number, number] {
  const at = (exponent: number): number => Math.min(2 ** exponent, Number.MAX_VALUE);
  const search = (low: number, high: number): [number, number] => {
    if (high - low <= 1) return [at(low), at(high)];
    const middle = Math.floor((low + high) / 2);
    return excess(at(middle)) > 0 ? search(middle, high) : search(low, middle);
  };
  return excess(at(LEAST_EXPONENT)) > 0 ? search(LEAST_EXPONENT, PAST_LARGEST_EXPONENT) : [0, at(LEAST_EXPONENT)];
}

/** Paule-Mandel: the τ² at which Q with the variances raised by it is k − 1, or 0 when Q is at most k − 1
 *  already. The root itself, to Brent's precision, where combine_effects stops within atol 1e-5 of it.
 *  #NUM! when the root is past the largest double: the equation is still above 0 there. */
export function pmTau2(studies: ExactStudies): Read<number> {
  const excess = pmExcess(studies);
  if (!(excess(0) > 0)) return 0;
  if (excess(Number.MAX_VALUE) > 0) return NUM_ERROR;
  const [low, high] = powerBracket(excess);
  return brentRoot(excess, low, high, ROOT_TOLERANCE);
}
