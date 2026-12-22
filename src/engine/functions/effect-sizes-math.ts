/**
 * COHEN.D and HEDGES.G over numbers already read, as pingouin's compute_effsize defines them:
 * independent groups over the pooled standard deviation, paired ones over the root of the two
 * variances' average, and Hedges' g as Cohen's d times pingouin's small-sample correction.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import { computeAverage, sampleSquaredDeviations, sampleVariance } from "./statistical-math";
import { atUnitScale, squaresLeaveRange } from "./unit-scale-math";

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

/** Cohen's d of two groups, paired or independent. d does not change when both groups are shifted by one power of
 *  two, so where a group's squares or the plain d leave the double range it is worked on both shifted to unit scale. */
export function cohenD(first: readonly number[], second: readonly number[], paired: boolean): number | SpreadsheetError {
  const plain = plainCohenD(first, second, paired);
  if (!effectLeavesRange(first, second, plain)) return plain;
  const exponent = scaleExponent([...first, ...second]);
  return plainCohenD(atUnitScale(first, exponent), atUnitScale(second, exponent), paired);
}

const leavesRange = (values: readonly number[]): boolean => squaresLeaveRange(values, sampleSquaredDeviations(values));

const effectLeavesRange = (first: readonly number[], second: readonly number[], plain: number | SpreadsheetError): boolean =>
  [...first, ...second].every(Number.isFinite) && (leavesRange(first) || leavesRange(second) || (typeof plain === "number" && !Number.isFinite(plain)));

function plainCohenD(first: readonly number[], second: readonly number[], paired: boolean): number | SpreadsheetError {
  const [one, two] = [summary(first), summary(second)];
  if (isSpreadsheetErrorValue(one)) return one;
  if (isSpreadsheetErrorValue(two)) return two;
  return standardized(one, two, paired ? averagedSpread(one, two) : pooledSpread(one, two));
}

/** pingouin's convert_effsize from Cohen's d to Hedges' g for groups of the two counts. */
export const hedgesCorrection = (firstCount: number, secondCount: number): number =>
  1 - CORRECTION_NUMERATOR / (CORRECTION_PER_VALUE * (firstCount + secondCount) - CORRECTION_OFFSET);

/** Hedges' g of two groups, paired or independent. */
export function hedgesG(first: readonly number[], second: readonly number[], paired: boolean): number | SpreadsheetError {
  const d = cohenD(first, second, paired);
  return isSpreadsheetErrorValue(d) ? d : d * hedgesCorrection(first.length, second.length);
}
