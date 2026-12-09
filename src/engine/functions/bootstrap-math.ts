/**
 * BOOTSTRAP.CI's rules, as scipy.stats.bootstrap computes them for one sample: the bootstrap
 * distribution from resamples drawn by a uniform stream, then the percentile, basic or BCa interval
 * (Efron and Tibshirani 14.3 and 15.4, following scipy's _bca_interval).
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { percentileInclusive } from "./analysis-math";
import { normalCdf, normalQuantile } from "./distribution-math";

export type Statistic = (sample: number[]) => number | SpreadsheetError;
export type IntervalMethod = "bca" | "percentile" | "basic";
export type Interval = [number, number];

const SIXTH = 1 / 6;
const HALF = 0.5;
const THREE_HALVES = 1.5;

/** The numbers, or the first error among them. */
function everyNumber(values: readonly (number | SpreadsheetError)[]): number[] | SpreadsheetError {
  const error = values.find(isSpreadsheetErrorValue);
  return error ?? values.filter((value): value is number => typeof value === "number");
}

/** The statistic of each of `resamples` resamples of `data`, each value drawn as ⌊u·n⌋ from `next`;
 *  the first error the statistic answers is the answer. */
export function bootstrapDistribution(data: readonly number[], resamples: number, next: () => number, statistic: Statistic): number[] | SpreadsheetError {
  return everyNumber(Array.from({ length: resamples }, () => statistic(Array.from(data, () => data[Math.floor(next() * data.length)] ?? 0))));
}

/** The point at `share` (0..1) of the distribution, linear between order statistics as numpy's percentile. */
function pointAt(sorted: readonly number[], share: number): number | SpreadsheetError {
  return Number.isNaN(share) ? NUM_ERROR : percentileInclusive([...sorted], share);
}

function intervalAt(sorted: readonly number[], lowShare: number, highShare: number): Interval | SpreadsheetError {
  const [low, high] = [pointAt(sorted, lowShare), pointAt(sorted, highShare)];
  if (isSpreadsheetErrorValue(low)) return low;
  return isSpreadsheetErrorValue(high) ? high : [low, high];
}

/** Φ, with the infinities scipy's ndtr maps to 0 and 1. */
const cdf = (z: number): number => (Number.isFinite(z) ? normalCdf(z) : z > 0 ? 1 : z < 0 ? 0 : Number.NaN);

/** Φ⁻¹, with 0 and 1 mapped to the infinities as scipy's ndtri. */
const quantile = (p: number): number => (p <= 0 ? Number.NEGATIVE_INFINITY : p >= 1 ? Number.POSITIVE_INFINITY : normalQuantile(p));

/** The share of the distribution below θ̂, ties counted half (scipy's _percentile_of_score). */
const shareBelow = (distribution: readonly number[], estimate: number): number =>
  distribution.reduce((count, value) => count + (value < estimate ? 1 : 0) + (value <= estimate ? 1 : 0), 0) / (2 * distribution.length);

/** The jackknife acceleration: Σu³ / (6 (Σu²)^{3/2}) of u = (n − 1)(θ̄ − θ₍ᵢ₎), scipy's a_hat. */
export function acceleration(data: readonly number[], statistic: Statistic): number | SpreadsheetError {
  const leftOut = everyNumber(data.map((_, index) => statistic(data.filter((_value, kept) => kept !== index))));
  if (isSpreadsheetErrorValue(leftOut)) return leftOut;
  const n = leftOut.length;
  const centre = leftOut.reduce((sum, value) => sum + value, 0) / n;
  const spread = leftOut.map((value) => (n - 1) * (centre - value));
  const cubes = spread.reduce((sum, value) => sum + value ** 3, 0) / n ** 3;
  const squares = spread.reduce((sum, value) => sum + value ** 2, 0) / n ** 2;
  return (SIXTH * cubes) / squares ** THREE_HALVES;
}

/** The BCa points: Φ(z₀ + (z₀ + z)/(1 − a(z₀ + z))) at z for α and 1 − α. */
export function bcaShares(z0: number, accelerationValue: number, alpha: number): Interval {
  const adjusted = (z: number): number => cdf(z0 + (z0 + z) / (1 - accelerationValue * (z0 + z)));
  const zAlpha = quantile(alpha);
  return [adjusted(zAlpha), adjusted(-zAlpha)];
}

export interface BootstrapInput {
  data: readonly number[];
  estimate: number;
  distribution: readonly number[];
  statistic: Statistic;
}

/** The interval at `confidence` (0..1) by `method`. */
export function bootstrapInterval(input: BootstrapInput, confidence: number, method: IntervalMethod): Interval | SpreadsheetError {
  const alpha = HALF * (1 - confidence);
  const sorted = input.distribution.toSorted((left, right) => left - right);
  if (method === "percentile") return intervalAt(sorted, alpha, 1 - alpha);
  if (method === "basic") {
    const interval = intervalAt(sorted, alpha, 1 - alpha);
    return isSpreadsheetErrorValue(interval) ? interval : [2 * input.estimate - interval[1], 2 * input.estimate - interval[0]];
  }
  const accelerationValue = acceleration(input.data, input.statistic);
  if (isSpreadsheetErrorValue(accelerationValue)) return accelerationValue;
  const [low, high] = bcaShares(quantile(shareBelow(sorted, input.estimate)), accelerationValue, alpha);
  return intervalAt(sorted, low, high);
}
