/**
 * MANNKENDALL.TEST: the Mann-Kendall trend test as pymannkendall computes it: the original test, Hamed and Rao's
 * and Yue and Wang's variance corrections for autocorrelation, and Hirsch and Slack's seasonal test, each with Sen's
 * slope and the Kendall-Theil intercept. A missing point (null) is skipped as pymannkendall skips NaN. Pure.
 */

import { averageRanks } from "./descriptive-math";
import { normalUpperQuantile, normalUpperTail } from "./distribution-math";
import { numpyMean } from "./numpy-sum";

export const MK_VARIANTS = ["original", "hamed_rao", "yue_wang", "seasonal"] as const;
export type MkVariant = (typeof MK_VARIANTS)[number];

export interface MkResult {
  trend: "increasing" | "decreasing" | "no trend";
  h: boolean;
  p: number;
  z: number;
  tau: number;
  s: number;
  varS: number;
  slope: number;
  intercept: number;
}

const HALF = 0.5;
const TWO_TAILS = 2;
const VARIANCE_DIVISOR = 18;
const TIE_TERM = 5;

const present = (values: readonly (number | null)[]): number[] => values.filter((value): value is number => value !== null);
const pairsBelow = (count: number): number => HALF * count * (count - 1);

/** S: the count of later points above each point less those below it. */
export function mkScore(values: readonly number[]): number {
  return values.reduce((score, value, at) => values.slice(at + 1).reduce((sum, later) => sum + Math.sign(later - value), score), 0);
}

/** S's variance, n(n − 1)(2n + 5)/18 less each tie group's t(t − 1)(2t + 5)/18. */
export function varianceOfS(values: readonly number[]): number {
  const counts = new Map<number, number>();
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
  const term = (count: number): number => count * (count - 1) * (2 * count + TIE_TERM);
  const ties = [...counts.values()].reduce((sum, count) => sum + term(count), 0);
  return (term(values.length) - ties) / VARIANCE_DIVISOR;
}

/** S less 1 toward 0, over its standard deviation (0 for an S of 0). */
const zScore = (s: number, varS: number): number => (s === 0 ? 0 : (s - Math.sign(s)) / Math.sqrt(varS));

/** Every pairwise slope (x[j] − x[i]) / (j − i), a pair with a missing point left out. */
function pairSlopes(values: readonly (number | null)[]): number[] {
  return values.flatMap((value, i) =>
    values.slice(i + 1).flatMap((later, offset) => (value === null || later === null ? [] : [(later - value) / (offset + 1)])),
  );
}

/** The positions of the points that are present. */
const presentPositions = (values: readonly (number | null)[]): number[] => values.flatMap((value, at) => (value === null ? [] : [at]));

/** np.nanmedian of a flat array, as pymannkendall takes its medians: the middle value, or the middle pair summed and
 *  halved, so it overflows where numpy's does. */
function nanMedian(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half] ?? Number.NaN;
  return sorted.length % 2 === 0 ? ((sorted[half - 1] ?? Number.NaN) + upper) / 2 : upper;
}

/** Sen's slope and the intercept median(x) − median(position)/period · slope. */
function sensLine(values: readonly (number | null)[], slopes: readonly number[], period: number): { slope: number; intercept: number } {
  const slope = nanMedian(slopes);
  return { slope, intercept: nanMedian(present(values)) - (nanMedian(presentPositions(values)) / period) * slope };
}

/** numpy-style autocorrelation of `values` at lags 0 … count − 1: Σ yₜyₜ₊ₖ / Σ yₜ², y about numpy's (pairwise) mean. */
function autocorrelations(values: readonly number[]): number[] {
  const centre = numpyMean(values);
  const centred = values.map((value) => value - centre);
  const lagged = (lag: number): number => centred.slice(lag).reduce((sum, value, at) => sum + value * (centred[at] ?? 0), 0) / values.length;
  const zero = lagged(0);
  return centred.map((_, lag) => lagged(lag) / zero);
}

/** scipy's norm.ppf(1 − α/2), as pymannkendall forms it: 1 − α/2 rounds to 1, an infinite cutoff, for a tiny α. */
function criticalZ(alpha: number): number {
  const upper = 1 - alpha / TWO_TAILS;
  return upper === 1 ? Number.POSITIVE_INFINITY : normalUpperQuantile(1 - upper);
}

/** Hamed and Rao's factor: the significant autocorrelations of the detrended series' ranks, each weighted. */
function hamedRaoFactor(detrended: readonly number[], alpha: number): number {
  const n = detrended.length;
  const bound = criticalZ(alpha) / Math.sqrt(n);
  const sum = autocorrelations(averageRanks(detrended))
    .slice(1)
    .reduce((total, acf, index) => {
      const lag = index + 1;
      return acf <= bound && acf >= -bound ? total : total + (n - lag) * (n - lag - 1) * (n - lag - 2) * acf;
    }, 0);
  return 1 + (TWO_TAILS / (n * (n - 1) * (n - 2))) * sum;
}

/** Yue and Wang's factor: 1 + 2 Σ (1 − k/n) ρₖ of the detrended series. */
function yueWangFactor(detrended: readonly number[]): number {
  const n = detrended.length;
  const sum = autocorrelations(detrended)
    .slice(1)
    .reduce((total, acf, index) => total + (1 - (index + 1) / n) * acf, 0);
  return 1 + TWO_TAILS * sum;
}

/** The test's verdict at alpha from z: a two-sided p-value and whether |z| passes the normal's 1 − α/2 point. */
function verdict(z: number, alpha: number): Pick<MkResult, "trend" | "h" | "p"> {
  const h = Math.abs(z) > criticalZ(alpha);
  const trend = h && z < 0 ? "decreasing" : h && z > 0 ? "increasing" : "no trend";
  return { trend, h, p: TWO_TAILS * normalUpperTail(Math.abs(z)) };
}

/** The original test and its two corrections over a series with missing points. */
function serialTest(values: readonly (number | null)[], variant: Exclude<MkVariant, "seasonal">, alpha: number): MkResult {
  const x = present(values);
  const s = mkScore(x);
  const line = sensLine(values, pairSlopes(values), 1);
  const detrended = x.map((value, at) => value - (at + 1) * line.slope);
  const factor = variant === "hamed_rao" ? hamedRaoFactor(detrended, alpha) : variant === "yue_wang" ? yueWangFactor(detrended) : 1;
  const varS = varianceOfS(x) * factor;
  const z = zScore(s, varS);
  return { ...verdict(z, alpha), z, tau: s / pairsBelow(x.length), s, varS, ...line };
}

/** Hirsch and Slack's seasonal test: S, its variance and the pairs summed over each season's own series. */
function seasonalTest(values: readonly (number | null)[], period: number, alpha: number): MkResult {
  const seasons = Array.from({ length: period }, (_, season) => values.filter((_value, at) => at % period === season));
  const totals = seasons
    .map(present)
    .reduce((sum, x) => ({ s: sum.s + mkScore(x), varS: sum.varS + varianceOfS(x), pairs: sum.pairs + pairsBelow(x.length) }), {
      s: 0,
      varS: 0,
      pairs: 0,
    });
  const z = zScore(totals.s, totals.varS);
  const line = sensLine(values, seasons.flatMap(pairSlopes), period);
  return { ...verdict(z, alpha), z, tau: totals.s / totals.pairs, s: totals.s, varS: totals.varS, ...line };
}

/** MANNKENDALL.TEST's result for the variant at significance alpha (period for the seasonal test). */
export const mannKendall = (values: readonly (number | null)[], variant: MkVariant, alpha: number, period: number): MkResult =>
  variant === "seasonal" ? seasonalTest(values, period, alpha) : serialTest(values, variant, alpha);
