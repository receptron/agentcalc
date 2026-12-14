/**
 * Inverse-variance pooling as statsmodels' combine_effects: the weighted mean of the effects and its standard
 * error, Cochran's Q, and the between-study variance τ² by DerSimonian-Laird or Paule-Mandel. Every
 * variance is finite and above 0.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import { brentRoot } from "./brent-math";
import type { Read } from "./table-args";

export interface Pooled {
  mean: number;
  standardError: number;
  /** Each study's share of the weights, adding to 1. */
  shares: number[];
}

// Doublings of PM's upper bound allowed when rounding leaves its estimating equation just above 0 there.
const BRACKET_DOUBLINGS = 8;

const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
const smallestOf = (values: readonly number[]): number => values.reduce((least, value) => Math.min(least, value), Number.POSITIVE_INFINITY);

/** The weights 1/vᵢ over the largest of them, vmin/vᵢ, so none overflows however small a variance is. */
const relativeWeights = (variances: readonly number[]): number[] => {
  const smallest = smallestOf(variances);
  return variances.map((variance) => smallest / variance);
};

/** Σ shareᵢ·effectᵢ, taken from the first effect so effects that never vary give it exactly, and halved
 *  first when an effect less the first would overflow. */
function shareWeightedMean(shares: readonly number[], effects: readonly number[]): number {
  const origin = effects[0] ?? 0;
  const offsets = effects.map((effect) => effect - origin);
  if (offsets.every(Number.isFinite)) return origin + total(offsets.map((offset, index) => (shares[index] ?? 0) * offset));
  return 2 * total(effects.map((effect, index) => (shares[index] ?? 0) * (effect / 2)));
}

/** The weighted mean of the effects, weights 1/vᵢ, with its standard error 1/√Σw. */
export function pooled(effects: readonly number[], variances: readonly number[]): Pooled {
  const relative = relativeWeights(variances);
  const sum = total(relative);
  const shares = relative.map((weight) => weight / sum);
  return { mean: shareWeightedMean(shares, effects), standardError: Math.sqrt(smallestOf(variances) / sum), shares };
}

/** Cochran's Q, Σ((yᵢ − ȳ)/√vᵢ)² about `mean`: a sum of squares, so never below 0 as Σwy² − (Σwy)²/Σw can
 *  be, and no square of a deviation is formed alone. A deviation past the largest number gives Q infinite,
 *  as it is: its square over any variance is past it too. */
export const cochranQ = (effects: readonly number[], variances: readonly number[], mean: number): number =>
  total(effects.map((effect, index) => ((effect - mean) / Math.sqrt(variances[index] ?? Number.NaN)) ** 2));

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

/** DerSimonian-Laird: (Q − (k − 1))/(Σw − Σw²/Σw), taken as 0 below 0. Σw − Σw²/Σw is Σwᵢ·Σⱼ≠ᵢwⱼ/Σw,
 *  in units of 1/vmin; it is 0, so τ² infinite, only when all but one weight is past the smallest double. */
export function dlTau2(variances: readonly number[], q: number): number {
  const freedom = variances.length - 1;
  if (!(q > freedom)) return 0;
  const relative = relativeWeights(variances);
  const others = othersOf(relative);
  const spread = total(relative.map((weight, index) => weight * (others[index] ?? 0))) / total(relative);
  return (q - freedom) * (smallestOf(variances) / spread);
}

/** PM's estimating equation at τ²: Q with every variance raised by τ², less k − 1. It falls as τ² grows. */
const pmExcess =
  (effects: readonly number[], variances: readonly number[]) =>
  (tau2: number): number => {
    const raised = variances.map((variance) => variance + tau2);
    return cochranQ(effects, raised, pooled(effects, raised).mean) - (variances.length - 1);
  };

/** Σ(yᵢ − ȳ)²/(k − 1): with every weight below 1/τ², Q at that τ² is at most k − 1, so PM's root is no larger. */
function rootBound(effects: readonly number[]): number {
  const scale = effects.reduce((largest, effect) => Math.max(largest, Math.abs(effect)), 0) || 1;
  const mean = total(effects.map((effect) => effect / scale)) / effects.length;
  return scale * scale * (total(effects.map((effect) => (effect / scale - mean) ** 2)) / (effects.length - 1));
}

/** The upper end of PM's search: rootBound, doubled while rounding still leaves the equation above 0. */
function bracketTop(excess: (tau2: number) => number, bound: number): number {
  const doublings = Array.from({ length: BRACKET_DOUBLINGS }, (_, step) => bound * 2 ** step);
  return doublings.find((top) => excess(top) <= 0) ?? Number.NaN;
}

/** Paule-Mandel: the τ² at which Q with the variances raised by it is k − 1, or 0 when Q is at most k − 1
 *  already. The root itself, to Brent's precision, where combine_effects stops within atol 1e-5 of it.
 *  #NUM! when no finite bracket is found. */
export function pmTau2(effects: readonly number[], variances: readonly number[]): Read<number> {
  const excess = pmExcess(effects, variances);
  if (!(excess(0) > 0)) return 0;
  const top = bracketTop(excess, rootBound(effects));
  return Number.isFinite(top) ? brentRoot(excess, 0, top, Number.MIN_VALUE) : NUM_ERROR;
}
