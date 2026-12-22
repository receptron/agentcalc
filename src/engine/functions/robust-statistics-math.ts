/**
 * MAD's, SEM's, IQR's, ENTROPY's and VARIATION's rules, as scipy.stats' median_abs_deviation, sem,
 * iqr, entropy and variation with their defaults. Each takes numbers already read and answers a number
 * or the error the Excel neighbour of each gives (MEDIAN, STDEV.S, QUARTILE, AVERAGE).
 */

import { DIV_ZERO_ERROR, finiteOrNum, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { mean, percentileInclusive, populationStdev, sumOfSquaredDeviations } from "./analysis-math";
import { atUnitScale, squaresLeaveRange } from "./unit-scale-math";
import { worksheetSampleStdev } from "./worksheet-spread-math";
import { normalQuantile } from "./distribution-math";
import { overflowSafe } from "./overflowSafe";
import { computeMedian } from "./statistical-math";

type Result = number | SpreadsheetError;

const UPPER_QUARTILE = 0.75;
const LOWER_QUARTILE = 0.25;
/** scipy's scale="normal": the MAD of a standard normal, so MAD over it estimates σ. */
export const NORMAL_MAD_SCALE = normalQuantile(UPPER_QUARTILE);

const isNumber = (value: Result): value is number => typeof value === "number";

/** An answer of values near the largest number, recalculated scaled down when its arithmetic overflows;
 *  one too large for a number is #NUM!. */
const scaledStatistic =
  (statistic: (values: number[]) => Result) =>
  (values: number[]): Result => {
    const answer = overflowSafe(statistic, 1)(values);
    return isNumber(answer) ? finiteOrNum(answer) : answer;
  };

const absoluteDeviation = scaledStatistic((values) => {
  const centre = computeMedian(values);
  return isNumber(centre) ? computeMedian(values.map((value) => Math.abs(value - centre))) : centre;
});

/** The median of |x − median|, over scale. No values, or a scale that is not positive: #NUM!. */
export function medianAbsoluteDeviation(values: number[], scale: number): Result {
  if (!(scale > 0)) return NUM_ERROR;
  const deviation = absoluteDeviation(values);
  return isNumber(deviation) ? finiteOrNum(deviation / scale) : deviation;
}

/** The sample standard deviation over √n; fewer than two values: #DIV/0!, as STDEV.S. */
export function standardError(values: number[]): Result {
  const deviation = worksheetSampleStdev(values);
  return isNumber(deviation) ? deviation / Math.sqrt(values.length) : deviation;
}

/** The third quartile less the first, interpolated as PERCENTILE.INC; no values: #NUM!. */
export const interquartileRange = scaledStatistic((values) => {
  const [lower, upper] = [percentileInclusive(values, LOWER_QUARTILE), percentileInclusive(values, UPPER_QUARTILE)];
  if (!isNumber(lower)) return lower;
  return isNumber(upper) ? upper - lower : upper;
});

/** The population standard deviation over the mean; no values, or a mean of 0: #DIV/0!. The ratio does not change
 *  with the values' power of two, so where their squares or the plain ratio leave the double range it is worked on
 *  the values shifted to unit scale. */
export function coefficientOfVariation(values: number[]): Result {
  const plain = plainVariation(values);
  const leaves = squaresLeaveRange(values, sumOfSquaredDeviations(values)) || (isNumber(plain) && !Number.isFinite(plain) && values.every(Number.isFinite));
  return leaves ? plainVariation(atUnitScale(values)) : plain;
}

function plainVariation(values: number[]): Result {
  if (values.length === 0) return DIV_ZERO_ERROR;
  const [centre, deviation] = [mean(values), populationStdev(values)];
  if (!isNumber(deviation)) return deviation;
  return centre === 0 ? DIV_ZERO_ERROR : deviation / centre;
}

const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

/** p·ln(p / q), 0 where p is 0 (scipy's rel_entr). */
const relativeTerm = (p: number, q: number): number => (p === 0 ? 0 : p * Math.log(p / q));

/** Weights that cannot be normalised: one below 0 or not finite is #NUM!, a total of 0 #DIV/0!. */
function weightsError(weights: readonly number[]): SpreadsheetError | undefined {
  if (weights.some((weight) => !(weight >= 0) || !Number.isFinite(weight))) return NUM_ERROR;
  return total(weights) > 0 ? undefined : DIV_ZERO_ERROR;
}

/** The weights over their total, divided by the largest first so the total cannot overflow. */
function normalised(weights: readonly number[]): number[] {
  const largest = weights.reduce((most, weight) => Math.max(most, weight), 0);
  const scaled = weights.map((weight) => weight / largest);
  const scaledTotal = total(scaled);
  return scaled.map((weight) => weight / scaledTotal);
}

/** Shannon's entropy −Σ p ln p of p normalised, or with q the Kullback-Leibler divergence Σ p ln(p/q)
 *  of both normalised, over ln(base). A q of 0 where p is not (an infinite divergence), or a base
 *  that is not positive or is 1, is #NUM!. */
export function entropy(p: readonly number[], q: readonly number[] | undefined, base: number): Result {
  const error = weightsError(p) ?? (q ? weightsError(q) : undefined);
  if (error) return error;
  if (!(base > 0) || base === 1 || !Number.isFinite(base)) return NUM_ERROR;
  const shares = q ? normalised(q) : undefined;
  const terms = normalised(p).map((share, index) => relativeTerm(share, shares ? (shares[index] ?? 0) : 1));
  const nats = q ? total(terms) : -total(terms);
  return Number.isFinite(nats) ? (nats + 0) / Math.log(base) : NUM_ERROR;
}
