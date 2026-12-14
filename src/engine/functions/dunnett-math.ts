/**
 * DUNNETT.TEST's rule: Dunnett's single-step test of each treatment's mean against the control's, as
 * scipy's dunnett: the pooled within-group variance on N − k degrees of freedom, each treatment's t, its p
 * value from the multivariate t (dunnett-tail-math.ts), and the 95% simultaneous interval. The means, the
 * differences and the statistics are exact rationals of the values (exactRational.ts), each rounded once.
 * Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { dunnettCritical, dunnettTail, loadingsOf, type DunnettSide } from "./dunnett-tail-math";
import { unitsValue } from "./exactMoments";
import { integerRoot, nearestOf, nearestRootOf, over, plus, ratio, times, unitsOf, UNIT_EXPONENT, type Rational } from "./exactRational";

export type DunnettAlternative = "two-sided" | "less" | "greater";
export const DUNNETT_ALTERNATIVES: readonly DunnettAlternative[] = ["two-sided", "less", "greater"];

// scipy's confidence_interval default.
const CONFIDENCE_LEVEL = 0.95;
const DUNNETT_HEADER: CellValue[] = ["group", "diff", "statistic", "pval", "lower", "upper"];
// The control is group 1; treatments are numbered after it.
const FIRST_TREATMENT = 2;
// The interval's √(se²) is taken this many binary digits finer than a unit, so the end, formed exactly from
// it, the exact diff and the critical value, is rounded once.
const ROOT_EXTRA_BITS = 64n;
const UNIT_DENOMINATOR = 1n << BigInt(UNIT_EXPONENT);

/** A group's count, Σu and Σu², u its values in units of 2^-1074. */
interface GroupSums {
  count: bigint;
  sum: bigint;
  squares: bigint;
}

function sumsOf(values: readonly number[]): GroupSums {
  const units = values.map(unitsOf);
  return {
    count: BigInt(values.length),
    sum: units.reduce((total, unit) => total + unit, 0n),
    squares: units.reduce((total, unit) => total + unit * unit, 0n),
  };
}

const meanOf = ({ sum, count }: GroupSums): Rational => ratio(sum, count);
/** Σ(u − ū)² = (nΣu² − (Σu)²)/n, in units squared. */
const withinSquares = ({ count, sum, squares }: GroupSums): Rational => ratio(count * squares - sum * sum, count);
const minus = (a: Rational, b: Rational): Rational => plus(a, ratio(-b.numerator, b.denominator));

/** The pooled variance's parts each row needs. */
interface Pooled {
  control: GroupSums;
  variance: Rational;
  df: number;
  side: DunnettSide;
  alternative: DunnettAlternative;
  loadings: ReturnType<typeof loadingsOf>;
  critical: number;
}

/** P(the comparisons pass t) for the alternative: "less" is "greater" mirrored. */
function pValue(statistic: number, pooled: Pooled): number {
  const bound = pooled.alternative === "two-sided" ? Math.abs(statistic) : pooled.alternative === "less" ? -statistic : statistic;
  return dunnettTail(bound, pooled.loadings, pooled.df, pooled.side);
}

/** t = diff / se, from t² = diff²/se² rounded once, signed as diff; ±infinity where se is 0. */
function statisticOf(difference: Rational, errorSquared: Rational): number {
  const sign = difference.numerator < 0n ? -1 : 1;
  if (errorSquared.numerator === 0n) return sign * Number.POSITIVE_INFINITY;
  return sign * nearestRootOf(over(times(difference, difference), errorSquared), 0);
}

const finiteOr = (value: number): CellValue => (Number.isFinite(value) ? value : NUM_ERROR);

/** diff + direction·c·se, rounded once: diff exact, c the double it is, se to ROOT_EXTRA_BITS more binary
 *  digits than a unit; #NUM! where the end is past the largest number. */
function endOf(difference: Rational, errorSquared: Rational, critical: number, direction: number): CellValue {
  if (!Number.isFinite(critical)) return NUM_ERROR;
  const finerError = integerRoot((errorSquared.numerator << (2n * ROOT_EXTRA_BITS)) / errorSquared.denominator);
  const allowance = ratio(BigInt(direction) * unitsOf(critical) * finerError, UNIT_DENOMINATOR);
  const finerDifference = ratio(difference.numerator << ROOT_EXTRA_BITS, difference.denominator);
  return finiteOr(nearestOf(plus(finerDifference, allowance), UNIT_EXPONENT + Number(ROOT_EXTRA_BITS)));
}

/** The interval's ends, the side the alternative leaves open blank. */
function boundsOf(difference: Rational, errorSquared: Rational, pooled: Pooled): [CellValue, CellValue] {
  const end = (direction: number): CellValue => endOf(difference, errorSquared, pooled.critical, direction);
  return [pooled.alternative === "less" ? "" : end(-1), pooled.alternative === "greater" ? "" : end(1)];
}

function treatmentRow(treatment: GroupSums, index: number, pooled: Pooled): CellValue[] {
  const difference = minus(meanOf(treatment), meanOf(pooled.control));
  const errorSquared = times(pooled.variance, ratio(treatment.count + pooled.control.count, treatment.count * pooled.control.count));
  const statistic = statisticOf(difference, errorSquared);
  return [
    index + FIRST_TREATMENT,
    finiteOr(unitsValue(difference)),
    Number.isFinite(statistic) ? statistic : NUM_ERROR,
    pValue(statistic, pooled),
    ...boundsOf(difference, errorSquared, pooled),
  ];
}

/** DUNNETT.TEST over the control (the first group) and the treatments: a header, then one row per
 *  treatment. No treatment, an empty group, or no degrees of freedom: #DIV/0!. With no spread in any
 *  group, a treatment whose mean differs has t #NUM! (infinite) and p 0 or 1; one whose mean is the
 *  control's makes the table #DIV/0!, where scipy answers nan. */
export function dunnett(groups: readonly number[][], alternative: DunnettAlternative): CellValue[][] | SpreadsheetError {
  const [control = [], ...treatments] = groups;
  const df = groups.reduce((total, group) => total + group.length, 0) - groups.length;
  if (treatments.length === 0 || groups.some((group) => group.length === 0) || df <= 0) return DIV_ZERO_ERROR;
  const sums = groups.map(sumsOf);
  const [controlSums = sumsOf(control), ...treatmentSums] = sums;
  const variance = over(sums.map(withinSquares).reduce(plus, ratio(0n, 1n)), ratio(BigInt(df), 1n));
  if (variance.numerator === 0n && treatmentSums.some((treatment) => minus(meanOf(treatment), meanOf(controlSums)).numerator === 0n)) return DIV_ZERO_ERROR;
  const side: DunnettSide = alternative === "two-sided" ? "two-sided" : "greater";
  const loadings = loadingsOf(
    control.length,
    treatments.map((treatment) => treatment.length),
  );
  const pooled: Pooled = {
    control: controlSums,
    variance,
    df,
    side,
    alternative,
    loadings,
    critical: dunnettCritical(1 - CONFIDENCE_LEVEL, loadings, df, side),
  };
  return [DUNNETT_HEADER, ...treatmentSums.map((treatment, index) => treatmentRow(treatment, index, pooled))];
}
