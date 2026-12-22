/**
 * Method comparison: Bland-Altman limits of agreement as R BlandAltmanLeh's `bland.altman.stats` gives them, and
 * Passing-Bablok regression as Passing and Bablok (1983) define it, its confidence ranks rounded half to even. Deming
 * regression is in deming-math.ts. The differences' moments are exact (exactRational.ts), so a bias or spread far below
 * the values' size survives.
 */

import { MAX_TABLE_CELLS } from "../cellArray";
import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { normalQuantile, studentUpperQuantile } from "./distribution-math";
import { unitsRoot, unitsValue } from "./exactMoments";
import { ratio, unitsOf } from "./exactRational";
import { medianOf } from "./impute-math";
import { roundHalfEven } from "./sample-math";

// BlandAltmanLeh's `two`: limits of agreement this many standard deviations either side of the bias.
const LIMIT_SDS = 1.96;
export const DEFAULT_CONFIDENCE = 0.95;
// A limit of agreement's standard error is the differences' sd times √(3/n) (Bland and Altman 1999).
const LIMIT_SE_FACTOR = 3n;
// Passing and Bablok's confidence half-width C = z·√(n(n − 1)(2n + 5)/18).
const RANK_VARIANCE_DIVISOR = 18;

export interface Estimate {
  estimate: number;
  lower: number;
  upper: number;
}

/** The upper quantile of the two-sided `confidence`, from its small tail so a confidence near 1 keeps its digits. */
const upperTail = (confidence: number): number => (1 - confidence) / 2;

/** The bias (mean of a − b) and the lower and upper limits of agreement, each with its confidence interval. */
export function blandAltman(a: readonly number[], b: readonly number[], confidence: number): Estimate[] | SpreadsheetError {
  const n = BigInt(a.length);
  if (n < 2n) return DIV_ZERO_ERROR;
  const differences = a.map((value, at) => unitsOf(value) - unitsOf(b[at] ?? 0));
  const sum = differences.reduce((total, unit) => total + unit, 0n);
  const spread = n * differences.reduce((total, unit) => total + unit * unit, 0n) - sum * sum;
  const [bias, sd] = [unitsValue(ratio(sum, n)), unitsRoot(ratio(spread, n * (n - 1n)))];
  const t = studentUpperQuantile(upperTail(confidence), a.length - 1);
  const around = (estimate: number, se: number): Estimate => ({ estimate, lower: estimate - t * se, upper: estimate + t * se });
  const limitSe = unitsRoot(ratio(LIMIT_SE_FACTOR * spread, n * n * (n - 1n)));
  const biasSe = unitsRoot(ratio(spread, n * n * (n - 1n)));
  return [around(bias, biasSe), around(bias - LIMIT_SDS * sd, limitSe), around(bias + LIMIT_SDS * sd, limitSe)];
}

/** The slope between two points, from halved steps when a whole step passes the largest number. */
function stepSlope(xi: number, xj: number, yi: number, yj: number): number {
  const [dx, dy] = [xj - xi, yj - yi];
  return Number.isFinite(dx) && Number.isFinite(dy) ? dy / dx : (yj / 2 - yi / 2) / (xj / 2 - xi / 2);
}

/** Every pairwise slope, leaving out 0/0 and −1; a vertical pair is ±∞ by the sign of its y step. */
function pairSlopes(x: readonly number[], y: readonly number[]): number[] {
  return x.flatMap((xi, i) =>
    x.slice(i + 1).flatMap((xj, offset) => {
      const [yi, yj] = [y[i] ?? 0, y[i + 1 + offset] ?? 0];
      if (xi === xj) return yi === yj ? [] : [Math.sign(yj - yi) * Number.POSITIVE_INFINITY];
      const slope = stepSlope(xi, xj, yi, yj);
      return slope === -1 ? [] : [slope];
    }),
  );
}

/** The mean of two slopes, halving each first when their sum passes the largest number. */
const midpoint = (lower: number, upper: number): number => (Number.isFinite(lower + upper) ? (lower + upper) / 2 : lower / 2 + upper / 2);

/** The k-th of the sorted slopes counted from 1, NaN past either end. */
const slopeAt = (sorted: readonly number[], k: number): number => (k >= 1 && k <= sorted.length ? (sorted[k - 1] ?? Number.NaN) : Number.NaN);

const pairCount = (n: number): number => (n * (n - 1)) / 2;

/** The shifted median of the sorted slopes. */
function medianSlope(sorted: readonly number[], shift: number): number {
  const count = sorted.length;
  return count % 2 === 1 ? slopeAt(sorted, (count + 1) / 2 + shift) : midpoint(slopeAt(sorted, count / 2 + shift), slopeAt(sorted, count / 2 + shift + 1));
}

/** Passing-Bablok's intercept and slope with their confidence intervals; #NUM! with no usable pair, or with more
 *  pairs than a sheet has cells. */
export function passingBablok(x: readonly number[], y: readonly number[], confidence: number): Estimate[] | SpreadsheetError {
  const n = x.length;
  if (pairCount(n) > MAX_TABLE_CELLS) return NUM_ERROR;
  const sorted = pairSlopes(x, y).toSorted((left, right) => left - right);
  const count = sorted.length;
  if (count === 0) return NUM_ERROR;
  const shift = sorted.filter((slope) => slope < -1).length;
  const middle = medianSlope(sorted, shift);
  const halfWidth = -normalQuantile(upperTail(confidence)) * Math.sqrt((n * (n - 1) * (2 * n + 5)) / RANK_VARIANCE_DIVISOR);
  const lowRank = roundHalfEven((count - halfWidth) / 2);
  const [lowSlope, highSlope] = [slopeAt(sorted, lowRank + shift), slopeAt(sorted, count - lowRank + 1 + shift)];
  const interceptAt = (slope: number): number => medianOf(x.map((value, at) => (y[at] ?? 0) - slope * value));
  const [first, second] = [interceptAt(highSlope), interceptAt(lowSlope)];
  return [
    { estimate: interceptAt(middle), lower: first > second ? second : first, upper: first > second ? first : second },
    { estimate: middle, lower: lowSlope, upper: highSlope },
  ];
}
