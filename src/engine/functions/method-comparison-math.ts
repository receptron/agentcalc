/**
 * Method comparison: Bland-Altman limits of agreement as R BlandAltmanLeh's `bland.altman.stats` gives them, Deming
 * regression in closed form (the line scipy's `odr` fits with the two errors' variance ratio) with jackknife standard
 * errors, and Passing-Bablok regression as Passing and Bablok (1983) define it, as R mcr's `mcreg` follows it.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { normalQuantile, studentQuantile } from "./distribution-math";
import { medianOf } from "./impute-math";
import { roundHalfEven } from "./sample-math";
import { sampleMean } from "./sampleMean";

// BlandAltmanLeh's `two`: limits of agreement this many standard deviations either side of the bias.
const LIMIT_SDS = 1.96;
export const DEFAULT_CONFIDENCE = 0.95;
// A limit of agreement's standard error is the differences' sd times √(3/n) (Bland and Altman 1999).
const LIMIT_SE_FACTOR = 3;
// Passing and Bablok's confidence half-width C = z·√(n(n − 1)(2n + 5)/18).
const RANK_VARIANCE_DIVISOR = 18;

export interface Estimate {
  estimate: number;
  lower: number;
  upper: number;
}

const sampleSd = (values: readonly number[]): number => {
  const centre = sampleMean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - centre) ** 2, 0) / (values.length - 1));
};

/** The bias (mean of a − b) and the lower and upper limits of agreement, each with its confidence interval. */
export function blandAltman(a: readonly number[], b: readonly number[], confidence: number): Estimate[] | SpreadsheetError {
  const n = a.length;
  if (n < 2) return DIV_ZERO_ERROR;
  const differences = a.map((value, at) => value - (b[at] ?? 0));
  const [bias, sd] = [sampleMean(differences), sampleSd(differences)];
  const [low, high] = [studentQuantile((1 - confidence) / 2, n - 1), studentQuantile((1 + confidence) / 2, n - 1)];
  const around = (estimate: number, se: number): Estimate => ({ estimate, lower: estimate + low * se, upper: estimate + high * se });
  const limitSe = Math.sqrt((sd * sd * LIMIT_SE_FACTOR) / n);
  return [around(bias, sd / Math.sqrt(n)), around(bias - LIMIT_SDS * sd, limitSe), around(bias + LIMIT_SDS * sd, limitSe)];
}

/** Deming's intercept and slope for errors in y with `ratio` times the variance of those in x. */
function demingLine(x: readonly number[], y: readonly number[], ratio: number): [number, number] {
  const [meanX, meanY] = [sampleMean(x), sampleMean(y)];
  const sum = (term: (at: number) => number): number => x.reduce((total, _, at) => total + term(at), 0);
  const sxx = sum((at) => ((x[at] ?? 0) - meanX) ** 2);
  const syy = sum((at) => ((y[at] ?? 0) - meanY) ** 2);
  const sxy = sum((at) => ((x[at] ?? 0) - meanX) * ((y[at] ?? 0) - meanY));
  const spread = syy - ratio * sxx;
  const slope = (spread + Math.sqrt(spread * spread + 4 * ratio * sxy * sxy)) / (2 * sxy);
  return [meanY - slope * meanX, slope];
}

/** The jackknife standard error of each coefficient over the fits leaving one point out. */
function jackknifeSe(x: readonly number[], y: readonly number[], ratio: number): number[] {
  const n = x.length;
  const fits = x.map((_, out) => demingLine(x.toSpliced(out, 1), y.toSpliced(out, 1), ratio));
  return [0, 1].map((at) => {
    const values = fits.map((fit) => fit[at] ?? 0);
    const centre = sampleMean(values);
    return Math.sqrt(((n - 1) / n) * values.reduce((sum, value) => sum + (value - centre) ** 2, 0));
  });
}

/** Deming regression's intercept and slope, each with its jackknife standard error; #DIV/0! when x and y do not
 *  co-vary. */
export function deming(x: readonly number[], y: readonly number[], ratio: number): [number, number][] | SpreadsheetError {
  if (x.length < 3) return DIV_ZERO_ERROR;
  const [intercept, slope] = demingLine(x, y, ratio);
  if (!Number.isFinite(slope)) return DIV_ZERO_ERROR;
  const [interceptSe = 0, slopeSe = 0] = jackknifeSe(x, y, ratio);
  return [
    [intercept, interceptSe],
    [slope, slopeSe],
  ];
}

/** Every pairwise slope, leaving out 0/0 and −1; a vertical pair is ±∞ by the sign of its y step. */
function pairSlopes(x: readonly number[], y: readonly number[]): number[] {
  return x.flatMap((xi, i) =>
    x.slice(i + 1).flatMap((xj, offset) => {
      const [dx, dy] = [xj - xi, (y[i + 1 + offset] ?? 0) - (y[i] ?? 0)];
      if (dx === 0) return dy === 0 ? [] : [Math.sign(dy) * Number.POSITIVE_INFINITY];
      const slope = dy / dx;
      return slope === -1 ? [] : [slope];
    }),
  );
}

/** The k-th of the sorted slopes counted from 1, NaN past either end. */
const slopeAt = (sorted: readonly number[], k: number): number => (k >= 1 && k <= sorted.length ? (sorted[k - 1] ?? Number.NaN) : Number.NaN);

/** Passing-Bablok's intercept and slope with their confidence intervals; #NUM! with no usable pair. */
export function passingBablok(x: readonly number[], y: readonly number[], confidence: number): Estimate[] | SpreadsheetError {
  const sorted = pairSlopes(x, y).toSorted((left, right) => left - right);
  const count = sorted.length;
  if (count === 0) return NUM_ERROR;
  const shift = sorted.filter((slope) => slope < -1).length;
  const middle = count % 2 === 1 ? slopeAt(sorted, (count + 1) / 2 + shift) : (slopeAt(sorted, count / 2 + shift) + slopeAt(sorted, count / 2 + shift + 1)) / 2;
  const n = x.length;
  const halfWidth = normalQuantile((1 + confidence) / 2) * Math.sqrt((n * (n - 1) * (2 * n + 5)) / RANK_VARIANCE_DIVISOR);
  const lowRank = roundHalfEven((count - halfWidth) / 2);
  const [lowSlope, highSlope] = [slopeAt(sorted, lowRank + shift), slopeAt(sorted, count - lowRank + 1 + shift)];
  const interceptAt = (slope: number): number => medianOf(x.map((value, at) => (y[at] ?? 0) - slope * value));
  return [
    { estimate: interceptAt(middle), lower: interceptAt(highSlope), upper: interceptAt(lowSlope) },
    { estimate: middle, lower: lowSlope, upper: highSlope },
  ];
}
