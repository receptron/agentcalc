/**
 * Inverse-variance pooling as statsmodels' combine_effects: the weighted mean of the effects and its standard
 * error, Cochran's Q, and the between-study variance τ² by DerSimonian-Laird or Paule-Mandel. Every
 * variance is finite and above 0.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import { brentRoot } from "./brent-math";
import { nearestOf, nearestRootOf, ratio, unitsOf, UNIT_EXPONENT } from "./exactRational";
import type { Read } from "./table-args";

/** Variances as `values` in units of `unit`: 1, or 2 where τ² added to them would pass the largest number. */
export interface Variances {
  values: readonly number[];
  unit: number;
}

export interface Pooled {
  /** The effect of the heaviest study. */
  origin: number;
  /** The mean less the origin, Σ shareᵢ·(yᵢ − origin), not rounded to the grid of the effects. */
  offset: number;
  mean: number;
  standardError: number;
  /** Each study's share of the weights, adding to 1. */
  shares: number[];
}

const HALVED_UNIT = 2;
// PM's root is searched for first among the powers of two from the least to past the largest double.
const LEAST_EXPONENT = -1074;
const PAST_LARGEST_EXPONENT = 1024;

const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
const smallestOf = (values: readonly number[]): number => values.reduce((least, value) => Math.min(least, value), Number.POSITIVE_INFINITY);

/** The variances as given, in units of 1. */
export const asVariances = (values: readonly number[]): Variances => ({ values, unit: 1 });

/** Every variance raised by τ²; halved first, in units of 2, where a sum would pass the largest number. */
export function raised(variances: readonly number[], tau2: number): Variances {
  const values = variances.map((variance) => variance + tau2);
  if (values.every(Number.isFinite)) return { values, unit: 1 };
  return { values: variances.map((variance) => variance / HALVED_UNIT + tau2 / HALVED_UNIT), unit: HALVED_UNIT };
}

/** The weights 1/vᵢ over the largest of them, vmin/vᵢ, so none overflows however small a variance is. */
function relativeWeights(values: readonly number[]): number[] {
  const smallest = smallestOf(values);
  return values.map((value) => smallest / value);
}

/** The heaviest study's effect and Σ shareᵢ·(yᵢ − it); with the origin 0 and every effect halved first when an
 *  effect less it would pass the largest number. */
function centreOf(shares: readonly number[], effects: readonly number[]): { origin: number; offset: number } {
  const heaviest = shares.reduce((best, share, index) => (share > (shares[best] ?? 0) ? index : best), 0);
  const origin = effects[heaviest] ?? 0;
  const offsets = effects.map((effect) => effect - origin);
  if (offsets.every(Number.isFinite)) return { origin, offset: total(offsets.map((offset, index) => (shares[index] ?? 0) * offset)) };
  return { origin: 0, offset: HALVED_UNIT * total(effects.map((effect, index) => (shares[index] ?? 0) * (effect / HALVED_UNIT))) };
}

/** 1/√Σw = √(unit·vmin/Σ(vmin/vᵢ)), rounded once from the exact quotient so a subnormal vmin keeps its digits. */
function standardErrorOf({ values, unit }: Variances, relativeTotal: number): number {
  const scaled = unitsOf(smallestOf(values)) * BigInt(unit);
  // nearestRootOf takes its value in squared units, 2^−2·1074.
  return nearestRootOf(ratio(scaled << BigInt(2 * UNIT_EXPONENT), unitsOf(relativeTotal)), UNIT_EXPONENT);
}

/** The weighted mean of the effects, weights 1/vᵢ, with its standard error 1/√Σw. */
export function pooled(effects: readonly number[], variances: Variances): Pooled {
  const relative = relativeWeights(variances.values);
  const sum = total(relative);
  const shares = relative.map((weight) => weight / sum);
  const { origin, offset } = centreOf(shares, effects);
  return { origin, offset, mean: origin + offset, standardError: standardErrorOf(variances, sum), shares };
}

/** Cochran's Q, Σ((yᵢ − ȳ)/√vᵢ)², each residual taken as (yᵢ − origin) − offset, so a mean between two doubles
 *  is not rounded to either first. A sum of squares, never below 0 as Σwy² − (Σwy)²/Σw can be, and a residual
 *  past the largest number gives Q infinite, as it is. */
export function cochranQ(effects: readonly number[], { values, unit }: Variances, { origin, offset }: Pooled): number {
  const terms = effects.map((effect, index) => ((effect - origin - offset) / Math.sqrt(values[index] ?? Number.NaN)) ** 2);
  return total(terms) / unit;
}

/** Each weight's companions' total, Σⱼ≠ᵢ wⱼ, from running sums on either side rather than Σw − wᵢ, which
 *  cancels when wᵢ is most of the total. */
function othersOf(weights: readonly number[]): number[] {
  const before = runningTotals(weights);
  const after = runningTotals(weights.toReversed()).toReversed();
  return weights.map((_, index) => (before[index] ?? 0) + (after[index] ?? 0));
}

/** The total of the values before each one. */
function runningTotals(values: readonly number[]): number[] {
  const running = { sum: 0 };
  return values.map((value) => {
    const before = running.sum;
    running.sum += value;
    return before;
  });
}

/** DerSimonian-Laird: (Q − (k − 1))/(Σw − Σw²/Σw), taken as 0 below 0. Σw − Σw²/Σw is Σwᵢ·Σⱼ≠ᵢwⱼ/Σw, a spread
 *  in units of 1/vmin; τ² = (Q − (k − 1))·vmin/spread is rounded once from the exact product and quotient.
 *  The spread is 0, so τ² infinite, only when all but one weight is past the smallest double. */
export function dlTau2(variances: readonly number[], q: number): number {
  const freedom = variances.length - 1;
  if (!(q > freedom)) return 0;
  if (!Number.isFinite(q)) return Number.POSITIVE_INFINITY;
  const relative = relativeWeights(variances);
  const others = othersOf(relative);
  const spread = total(relative.map((weight, index) => weight * (others[index] ?? 0))) / total(relative);
  if (spread === 0) return Number.POSITIVE_INFINITY;
  const excess = unitsOf(q) - unitsOf(freedom);
  return nearestOf(ratio(excess * unitsOf(smallestOf(variances)), unitsOf(spread)), UNIT_EXPONENT);
}

/** PM's estimating equation at τ²: Q with every variance raised by τ², less k − 1. It falls as τ² grows. */
const pmExcess =
  (effects: readonly number[], variances: readonly number[]) =>
  (tau2: number): number => {
    const raisedVariances = raised(variances, tau2);
    return cochranQ(effects, raisedVariances, pooled(effects, raisedVariances)) - (variances.length - 1);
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
 *  #NUM! when the root is past the largest double: the equation, which falls as τ² grows, is still above 0 there. */
export function pmTau2(effects: readonly number[], variances: readonly number[]): Read<number> {
  const excess = pmExcess(effects, variances);
  if (!(excess(0) > 0)) return 0;
  if (excess(Number.MAX_VALUE) > 0) return NUM_ERROR;
  const [low, high] = powerBracket(excess);
  return brentRoot(excess, low, high, Number.MIN_VALUE);
}
