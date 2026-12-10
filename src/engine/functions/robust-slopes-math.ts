/**
 * The rules of THEILSLOPES and SIEGELSLOPES, as scipy's `theilslopes(y, x, alpha)` and
 * `siegelslopes(y, x, method)` compute them: the slopes between pairs of points (pairs with equal x
 * left out), Theil-Sen's median of them with Sen's confidence limits, Siegel's median of each point's
 * median slope, and the intercepts each names. Medians are scipy's `stats.quantile(…, 0.5)`.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { normalQuantile } from "./distribution-math";

export type SiegelMethod = "hierarchical" | "separate";
export const SIEGEL_METHODS: readonly SiegelMethod[] = ["hierarchical", "separate"];

export interface TheilSen {
  slope: number;
  intercept: number;
  lowSlope: number;
  highSlope: number;
}

export interface Line {
  slope: number;
  intercept: number;
}

const HALF = 0.5;
const SEN_DIVISOR = 18;
const SEN_SCALE = 5;

/**
 * scipy's median: `(1 − g)·y[j] + g·y[j + 1]` of the sorted values, as its quantile at 0.5; NaN for no
 * values or when one is NaN, as scipy's quantile propagates it.
 */
export function scipyMedian(values: readonly number[]): number {
  if (values.length === 0 || values.some(Number.isNaN)) return Number.NaN;
  const sorted = values.toSorted((a, b) => a - b);
  const position = HALF * sorted.length + HALF;
  const index = Math.floor(position) - 1;
  const share = position % 1;
  return (1 - share) * (sorted[index] ?? 0) + share * (sorted[Math.min(index + 1, sorted.length - 1)] ?? 0);
}

/** The values that are not NaN, as scipy's nan_policy "omit" keeps them. */
const withoutNaN = (values: readonly number[]): number[] => values.filter((value) => !Number.isNaN(value));

/** The slope from point j to point i, or undefined where scipy's is NaN: equal x, or differences that overflow to ∞/∞. */
function pairSlope(ys: readonly number[], xs: readonly number[], i: number, j: number): number | undefined {
  const run = (xs[i] ?? 0) - (xs[j] ?? 0);
  const slope = ((ys[i] ?? 0) - (ys[j] ?? 0)) / run;
  return run === 0 || Number.isNaN(slope) ? undefined : slope;
}

/** Whether no two points have different x, where there is no slope at all. */
const noSlope = (xs: readonly number[]): boolean => xs.every((x) => x === xs[0]);

/** The slopes of every pair i < j with different x, as scipy takes the upper triangle. */
export function pairSlopes(ys: readonly number[], xs: readonly number[]): number[] {
  return xs.flatMap((_, i) => xs.slice(i + 1).flatMap((__, offset) => pairSlope(ys, xs, i, i + 1 + offset) ?? []));
}

/** How many times each value repeats, for the values that do. */
function tieCounts(values: readonly number[]): number[] {
  const counts = values.reduce((seen, value) => seen.set(value, (seen.get(value) ?? 0) + 1), new Map<number, number>());
  return [...counts.values()].filter((count) => count > 1);
}

const tieTerm = (count: number): number => count * (count - 1) * (2 * count + SEN_SCALE);

/** numpy's rounding of a half to the even neighbour. */
function roundHalfEven(value: number): number {
  const rounded = Math.round(value);
  return Math.abs(value % 1) === HALF && rounded % 2 !== 0 ? rounded - 1 : rounded;
}

/**
 * Sen's confidence limits of the median slope: the sorted slopes at the ranks scipy picks, NaN when
 * Sen's variance is negative. The ranks count only finite slopes, as scipy's N does, though they index
 * every slope (a run of x too short to divide by gives an infinite one).
 */
function confidenceLimits(sortedSlopes: readonly number[], ys: readonly number[], xs: readonly number[], alpha: number): [number, number] {
  const tail = alpha > HALF ? 1 - alpha : alpha;
  // An alpha whose half underflows to 0 is ndtri(0) = −∞, the widest limits; scipy raises there instead.
  const z = tail / 2 > 0 ? normalQuantile(tail / 2) : Number.NEGATIVE_INFINITY;
  const [count, n] = [sortedSlopes.filter(Number.isFinite).length, ys.length];
  const variance = (n * (n - 1) * (2 * n + SEN_SCALE) - [...tieCounts(xs), ...tieCounts(ys)].reduce((sum, ties) => sum + tieTerm(ties), 0)) / SEN_DIVISOR;
  if (variance < 0) return [Number.NaN, Number.NaN];
  const sigma = Math.sqrt(variance);
  const upper = Math.min(roundHalfEven((count - z * sigma) / 2), count - 1);
  const lower = Math.max(roundHalfEven((count + z * sigma) / 2) - 1, 0);
  return [sortedSlopes[lower] ?? Number.NaN, sortedSlopes[upper] ?? Number.NaN];
}

/** Theil-Sen's line with scipy's "separate" intercept (median y less the slope times median x); #DIV/0! when every x is equal. */
export function theilSen(ys: readonly number[], xs: readonly number[], alpha: number): TheilSen | SpreadsheetError {
  if (noSlope(xs)) return DIV_ZERO_ERROR;
  const slopes = pairSlopes(ys, xs).toSorted((a, b) => a - b);
  const slope = scipyMedian(slopes);
  const [lowSlope, highSlope] = confidenceLimits(slopes, ys, xs, alpha);
  return { slope, intercept: scipyMedian(ys) - slope * scipyMedian(xs), lowSlope, highSlope };
}

/** Each point's slopes to every other point with a different x, as one row of scipy's slope matrix. */
const slopesFrom = (ys: readonly number[], xs: readonly number[], i: number): number[] =>
  xs.flatMap((_, j) => (j === i ? [] : (pairSlope(ys, xs, i, j) ?? [])));

/** Siegel's repeated medians: the median over points of each point's median slope; #DIV/0! when every x is equal. */
export function siegel(ys: readonly number[], xs: readonly number[], method: SiegelMethod): Line | SpreadsheetError {
  if (noSlope(xs)) return DIV_ZERO_ERROR;
  const rows = xs.map((_, i) => slopesFrom(ys, xs, i));
  const slope = scipyMedian(rows.map(scipyMedian));
  if (method === "hierarchical") return { slope, intercept: scipyMedian(ys.map((y, i) => y - slope * (xs[i] ?? 0))) };
  const intercepts = rows.map((_, i) => scipyMedian(siegelIntercepts(ys, xs, i)));
  return { slope, intercept: scipyMedian(intercepts) };
}

/** Point i's intercepts through each other point with a different x, y_i − slope_ij·x_i, NaN ones left out as scipy's nanmedian leaves them. */
const siegelIntercepts = (ys: readonly number[], xs: readonly number[], i: number): number[] =>
  withoutNaN(slopesFrom(ys, xs, i).map((slope) => (ys[i] ?? 0) - slope * (xs[i] ?? 0)));
