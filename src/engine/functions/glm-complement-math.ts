/**
 * A binomial identity fit with a constant column, fitted on its failures where that rounds its shares' distances to
 * the far edge less: a share p keeps 1 − p to a relative ε·p/(1 − p), worst at the largest p short of 1, and a failure
 * share likewise. So the failures are fitted where the smallest failure share above 0 is below the smallest success
 * share, and no row is without successes: such a row's fitted mean can sit near 0, which reflection puts near 1. Their fit is the same model reflected, μ′ = 1 − μ, so its
 * covariance is the successes' and only the coefficients map back. It is taken only where every row's trials are at
 * most 2^53 and its failures are its trials less its successes exactly. Pure.
 */

import { ddAdd, ddDivideBy, ddOf, ddValue, twoSum } from "./double-double-math";
import { nearestOf, over, type Rational, ratio, UNIT_EXPONENT, unitsOf } from "./exactRational";
import { predictorRounding } from "./glm-observed-math";
import { constantEntry } from "./glm-settle-math";

/** The design's first constant column and its entry, through which 1 = entry · (1/entry) enters the predictor. */
export interface ConstantColumn {
  column: number;
  entry: number;
}

// The doubles' integers end here; past it a count's own rounding, and a share's, can exceed its sampling error.
const MOST_TRIALS = 2 ** 53;

/** Whether the row's failures may stand for its successes: trials within the doubles' integers, and trials −
 *  successes exact. */
const exactlyComplemented = (trials: number, successes: number): boolean => trials <= MOST_TRIALS && twoSum(trials, -successes)[1] === 0;

/** The failure shares, from the counts, and the constant column to map back through, where every row's failures may
 *  stand for its successes; null without a constant column or where one may not. */
export function complementedSide(
  successes: readonly number[],
  trials: readonly number[],
  design: readonly (readonly number[])[],
): { failures: number[]; constant: ConstantColumn } | null {
  const constant = constantEntry(design);
  if (constant === null) return null;
  const trialsAt = (row: number): number => trials[row] ?? 1;
  if (!successes.every((count, row) => exactlyComplemented(trialsAt(row), count))) return null;
  return { failures: successes.map((count, row) => (trialsAt(row) - count) / trialsAt(row)), constant };
}

/** complementedSide's, where every row has successes and the smallest failure share above 0 is below the smallest
 *  success share; null where the successes are fitted as they are (ties included). */
export function failureSide(
  successes: readonly number[],
  trials: readonly number[],
  design: readonly (readonly number[])[],
): { failures: number[]; constant: ConstantColumn } | null {
  if (!successes.every((count) => count > 0)) return null;
  const side = complementedSide(successes, trials, design);
  if (side === null) return null;
  const smallestAbove0 = (shares: readonly number[]): number => shares.reduce((least, share) => (share > 0 ? Math.min(least, share) : least), Infinity);
  const nearestNone = smallestAbove0(successes.map((count, row) => count / (trials[row] ?? 1)));
  return smallestAbove0(side.failures) < nearestNone ? side : null;
}

// A rounding at most this share of 1 − μ (or of μ) leaves it half its digits; it bounds that rounding only.
const RESOLVED_TAIL_SHARE = Math.sqrt(Number.EPSILON);

/** Whether every fitted mean's upper tail 1 − μ keeps its digits: the mean's rounding, ε, is within
 *  RESOLVED_TAIL_SHARE of 1 − μ. A mean at or below ½ always does. */
export const tailResolved = (means: readonly number[]): boolean => means.every((mean) => Number.EPSILON <= RESOLVED_TAIL_SHARE * (1 - mean));

/** Whether every row's fitted mean keeps its digits against its predictor's rounding: within RESOLVED_TAIL_SHARE of
 *  the nearer of μ and 1 − μ, so a mean a retry forms by cancellation is not taken as resolved. */
export const predictorsResolved = (columns: readonly (readonly number[])[], coefficients: readonly number[], means: readonly number[]): boolean =>
  means.every(
    (mean, row) =>
      predictorRounding(
        columns.map((column) => column[row] ?? 0),
        coefficients,
      ) <=
      RESOLVED_TAIL_SHARE * Math.min(mean, 1 - mean),
  );

// The power of two a coefficient's variance may grow by, its information's diagonal times its covariance's, before an
// inverse's ε-sized rounding grows past RESOLVED_TAIL_SHARE of it: half the digits.
const RESOLVED_INFLATION_EXPONENT = Math.log2(RESOLVED_TAIL_SHARE / Number.EPSILON);

/** Whether a binomial identity fit's covariance keeps half its digits through the inverse: each coefficient's Fisher
 *  diagonal, Σ T·x²/(μ(1 − μ)), times its variance (stored over 2^exponent) within RESOLVED_INFLATION_EXPONENT. */
export function inversionResolved(columns: readonly (readonly number[])[], trials: readonly number[], means: readonly number[], fit: CovarianceOf): boolean {
  return columns.every((column, j) => {
    const information = column.reduce((total, entry, row) => total + ((trials[row] ?? 1) * entry ** 2) / ((means[row] ?? 0) * (1 - (means[row] ?? 0))), 0);
    const inflation = Math.log2(information) + Math.log2(fit.covariance[j]?.[j] ?? Number.NaN) + (fit.covarianceExponent ?? 0);
    return inflation <= RESOLVED_INFLATION_EXPONENT;
  });
}

/** A fit's covariance, stored over 2^covarianceExponent. */
interface CovarianceOf {
  covariance: readonly (readonly number[])[];
  covarianceExponent?: number;
}

/** The successes' coefficients from the failures': 1 − Σ xⱼβ′ⱼ with 1 = entry · (1/entry) on the constant column. */
export const successCoefficients = (failureCoefficients: readonly number[], { column, entry }: ConstantColumn): number[] =>
  failureCoefficients.map((coefficient, at) => (at === column ? reciprocalLess(entry, coefficient) : -coefficient));

// 1/entry carried to twice the doubles' digits, so a coefficient near it keeps its difference and rounds once.
const reciprocalLess = (entry: number, coefficient: number): number => ddValue(ddAdd(ddDivideBy(ddOf(1), entry), ddOf(-coefficient)));

/** A constant-only fit's coefficient from its count totals, Σs / (ΣT·entry), exactly. */
export function constantOnlyShare(successes: readonly number[], trials: readonly number[], entry: number): Rational {
  const total = (values: readonly number[]): bigint => values.reduce((sum, value) => sum + unitsOf(value), 0n);
  const [successUnits, trialUnits] = [total(successes), total(successes.map((_, row) => trials[row] ?? 1))];
  return over(ratio(successUnits << BigInt(UNIT_EXPONENT), 1n), ratio(trialUnits * unitsOf(entry), 1n));
}

/** constantOnlyShare rounded once in the scaled column's units: mapped back from the failures' it would round in the
 *  failure share and again in 1/entry less it. */
export const constantOnlyCoefficient = (successes: readonly number[], trials: readonly number[], entry: number): number =>
  nearestOf(constantOnlyShare(successes, trials, entry), 0);
