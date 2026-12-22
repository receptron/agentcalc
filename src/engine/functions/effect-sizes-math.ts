/**
 * COHEN.D and HEDGES.G over numbers already read, as pingouin's compute_effsize defines them:
 * independent groups over the pooled standard deviation, paired ones over the root of the two
 * variances' average, and Hedges' g as Cohen's d times pingouin's small-sample correction.
 */

import { DIV_ZERO_ERROR, finiteOrNum, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { exactEffectSize, needsExactWork } from "./exact-sample-statistics-math";
import { ratio, type Rational } from "./exactRational";
import { computeAverage, sampleVariance } from "./statistical-math";

const MIN_GROUP = 2;
// Hedges and Olkin's approximation of the gamma-function factor: 1 − 3 / (4N − 9).
const CORRECTION_NUMERATOR = 3;
const CORRECTION_PER_VALUE = 4;
const CORRECTION_OFFSET = 9;
const HALF = 0.5;

interface GroupSummary {
  mean: number;
  variance: number;
  count: number;
}

/** A group's mean and sample variance; fewer than two numbers is #DIV/0!. */
function summary(values: readonly number[]): GroupSummary | SpreadsheetError {
  if (values.length < MIN_GROUP) return DIV_ZERO_ERROR;
  const mean = computeAverage([...values]);
  const variance = sampleVariance([...values]);
  if (isSpreadsheetErrorValue(mean)) return mean;
  return isSpreadsheetErrorValue(variance) ? variance : { mean, variance, count: values.length };
}

/** (x̄ − ȳ) over a spread; a spread of 0 is #DIV/0!. */
function standardized(first: GroupSummary, second: GroupSummary, spread: number): number | SpreadsheetError {
  return spread > 0 ? (first.mean - second.mean) / spread : DIV_ZERO_ERROR;
}

/** The pooled standard deviation of two independent groups. */
const pooledSpread = (first: GroupSummary, second: GroupSummary): number =>
  Math.sqrt(((first.count - 1) * first.variance + (second.count - 1) * second.variance) / (first.count + second.count - MIN_GROUP));

/** The root of the two variances' average, pingouin's spread for paired samples (d_av). */
const averagedSpread = (first: GroupSummary, second: GroupSummary): number => Math.sqrt(HALF * (first.variance + second.variance));

/** Whether two groups are worked exactly: two or more values each, one past the plain scale, all finite. */
const worksExactly = (first: readonly number[], second: readonly number[]): boolean =>
  first.length >= MIN_GROUP && second.length >= MIN_GROUP && needsExactWork([...first, ...second]);

/** The exact effect size times `correction`, #DIV/0! where neither group has a spread. */
function exactEffect(first: readonly number[], second: readonly number[], paired: boolean, correction: Rational): number | SpreadsheetError {
  const size = exactEffectSize(first, second, paired, correction);
  return size === null ? DIV_ZERO_ERROR : finiteOrNum(size);
}

/** Cohen's d of two groups, paired or independent. */
export function cohenD(first: readonly number[], second: readonly number[], paired: boolean): number | SpreadsheetError {
  if (worksExactly(first, second)) return exactEffect(first, second, paired, ratio(1n, 1n));
  const [one, two] = [summary(first), summary(second)];
  if (isSpreadsheetErrorValue(one)) return one;
  if (isSpreadsheetErrorValue(two)) return two;
  return standardized(one, two, paired ? averagedSpread(one, two) : pooledSpread(one, two));
}

/** pingouin's convert_effsize from Cohen's d to Hedges' g for groups of the two counts. */
export const hedgesCorrection = (firstCount: number, secondCount: number): number =>
  1 - CORRECTION_NUMERATOR / (CORRECTION_PER_VALUE * (firstCount + secondCount) - CORRECTION_OFFSET);

/** The same correction as an exact ratio, (4N − 12) / (4N − 9). */
const exactHedgesCorrection = (count: number): Rational => {
  const scaled = BigInt(CORRECTION_PER_VALUE * count);
  return ratio(scaled - BigInt(CORRECTION_OFFSET + CORRECTION_NUMERATOR), scaled - BigInt(CORRECTION_OFFSET));
};

/** Hedges' g of two groups, paired or independent. */
export function hedgesG(first: readonly number[], second: readonly number[], paired: boolean): number | SpreadsheetError {
  if (worksExactly(first, second)) return exactEffect(first, second, paired, exactHedgesCorrection(first.length + second.length));
  const d = cohenD(first, second, paired);
  return isSpreadsheetErrorValue(d) ? d : d * hedgesCorrection(first.length, second.length);
}
