/**
 * The rule of QUANTILE, as numpy's `quantile(values, q, method=…)` computes it (numpy's `_quantile`):
 * the values sorted, an index into them per method, and for the continuous methods numpy's
 * interpolation between the two values either side of it.
 */

import { finiteOrNum, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

export const QUANTILE_METHODS = [
  "linear",
  "lower",
  "higher",
  "midpoint",
  "nearest",
  "inverted_cdf",
  "averaged_inverted_cdf",
  "closest_observation",
  "interpolated_inverted_cdf",
  "hazen",
  "weibull",
  "median_unbiased",
  "normal_unbiased",
] as const;
export type QuantileMethod = (typeof QUANTILE_METHODS)[number];

/** A method's answer from the sorted values (at least one) at q. */
type QuantileRule = (sorted: readonly number[], q: number) => number;

const HALF = 0.5;
const ONE_THIRD = 1 / 3;
const THREE_EIGHTHS = 3 / 8;

/** Python's modulo 2, never negative, as numpy's `%` on a floor. */
const parity = (whole: number): number => ((whole % 2) + 2) % 2;

/** numpy's `around`: the nearest whole number, a half to the even one. */
function roundHalfEven(value: number): number {
  const below = Math.floor(value);
  if (value - below !== HALF) return Math.round(value);
  return parity(below) === 0 ? below : below + 1;
}

/** numpy's `_lerp`: from the lower value below a weight of one half, back from the upper one at or above it. */
function lerp(low: number, high: number, weight: number): number {
  const difference = high - low;
  return weight >= HALF ? high - difference * (1 - weight) : low + difference * weight;
}

/** The value at an index, held to the sorted values' ends as numpy clips it. */
const valueAt = (sorted: readonly number[], index: number): number => sorted[Math.min(Math.max(index, 0), sorted.length - 1)] ?? Number.NaN;

/** A discrete method: the value at the index `index(n, q)` gives. */
const atIndex =
  (index: (n: number, q: number) => number): QuantileRule =>
  (sorted, q) =>
    valueAt(sorted, index(sorted.length, q));

/** numpy's `_discrete_interpolation_to_boundaries`: the index below `virtual` where `takesBelow`, else the one above. */
function boundary(virtual: number, takesBelow: (gamma: number, virtual: number) => boolean): number {
  const below = Math.floor(virtual);
  return takesBelow(virtual - below, virtual) ? below : below + 1;
}

/** A continuous method: numpy's interpolation at `virtual(n, q)`, the weight adjusted by `weightOf`; the
 *  end value at or past either end, where numpy takes the same value on both sides. */
const interpolated =
  (virtual: (n: number, q: number) => number, weightOf: (gamma: number, virtual: number) => number = (gamma) => gamma): QuantileRule =>
  (sorted, q) => {
    const at = virtual(sorted.length, q);
    if (at >= sorted.length - 1) return valueAt(sorted, sorted.length - 1);
    if (at < 0) return valueAt(sorted, 0);
    const below = Math.floor(at);
    return lerp(valueAt(sorted, below), valueAt(sorted, below + 1), weightOf(at - below, at));
  };

/** numpy's `_compute_virtual_index` for Hyndman and Fan's plotting positions (alpha, beta). */
const plotted = (alpha: number, beta: number): QuantileRule => interpolated((n, q) => n * q + (alpha + q * (1 - alpha - beta)) - 1);

const linearIndex = (n: number, q: number): number => (n - 1) * q;

const RULES: Readonly<Record<QuantileMethod, QuantileRule>> = {
  linear: interpolated(linearIndex),
  lower: atIndex((n, q) => Math.floor(linearIndex(n, q))),
  higher: atIndex((n, q) => Math.ceil(linearIndex(n, q))),
  nearest: atIndex((n, q) => roundHalfEven(linearIndex(n, q))),
  midpoint: interpolated(
    (n, q) => HALF * (Math.floor(linearIndex(n, q)) + Math.ceil(linearIndex(n, q))),
    (_gamma, at) => (at % 1 === 0 ? 0 : HALF),
  ),
  inverted_cdf: atIndex((n, q) => boundary(n * q - 1, (gamma) => gamma === 0)),
  averaged_inverted_cdf: interpolated(
    (n, q) => n * q - 1,
    (gamma) => (gamma === 0 ? HALF : 1),
  ),
  closest_observation: atIndex((n, q) => boundary(n * q - 1 - HALF, (gamma, at) => gamma === 0 && parity(Math.floor(at)) === 1)),
  interpolated_inverted_cdf: plotted(0, 1),
  hazen: plotted(HALF, HALF),
  weibull: plotted(0, 0),
  median_unbiased: plotted(ONE_THIRD, ONE_THIRD),
  normal_unbiased: plotted(THREE_EIGHTHS, THREE_EIGHTHS),
};

/** numpy's quantile of `values` at q by `method`. No values, or q outside 0 to 1, is #NUM!; an answer
 *  past the largest number (two values far apart) is #NUM! too. */
export function quantile(values: readonly number[], q: number, method: QuantileMethod): number | SpreadsheetError {
  if (values.length === 0 || !(q >= 0 && q <= 1)) return NUM_ERROR;
  const sorted = values.toSorted((a, b) => a - b);
  return finiteOrNum(sortedQuantile(sorted, q, method));
}

/** numpy's quantile at q (0 to 1) by `method` of values already sorted rising (at least one), as numpy
 *  computes it: an answer past the largest number stays infinite. */
export const sortedQuantile = (sorted: readonly number[], q: number, method: QuantileMethod): number => RULES[method](sorted, q);
