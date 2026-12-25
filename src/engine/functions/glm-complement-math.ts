/**
 * A binomial identity fit with a constant column whose observed shares come nearer all their trials than none, fitted
 * on its failures: a share within ulps of 1 keeps only a few digits of 1 − μ, and the failures' share near 0 keeps
 * them. Their fit is the same model reflected, μ′ = 1 − μ, so its covariance is the successes' and only the
 * coefficients map back. It is taken only where every row's trials are at most 2^53 and its failures are its trials
 * less its successes exactly: there a share's rounding stays far below its binomial sampling error on either side,
 * where past 2^53 trials one ulp of a share near ½, coarser among the failures above ½, can be many standard errors.
 * Pure.
 */

import { twoSum } from "./double-double-math";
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

/** The failure shares, from the counts, and the constant column to map back through, where some row is nearer all
 *  its trials than any row is to none and every row's failures may stand for its successes; null where the successes
 *  are fitted as they are (ties included). */
export function failureSide(
  successes: readonly number[],
  trials: readonly number[],
  design: readonly (readonly number[])[],
): { failures: number[]; constant: ConstantColumn } | null {
  const constant = constantEntry(design);
  if (constant === null) return null;
  const trialsAt = (row: number): number => trials[row] ?? 1;
  if (!successes.every((count, row) => exactlyComplemented(trialsAt(row), count))) return null;
  const failures = successes.map((count, row) => (trialsAt(row) - count) / trialsAt(row));
  const smallest = (shares: readonly number[]): number => shares.reduce((least, share) => Math.min(least, share), Infinity);
  const nearestNone = smallest(successes.map((count, row) => count / trialsAt(row)));
  return smallest(failures) < nearestNone ? { failures, constant } : null;
}

/** The successes' coefficients from the failures': 1 − Σ xⱼβ′ⱼ with 1 = entry · (1/entry) on the constant column. */
export const successCoefficients = (failureCoefficients: readonly number[], { column, entry }: ConstantColumn): number[] =>
  failureCoefficients.map((coefficient, at) => (at === column ? 1 / entry - coefficient : -coefficient));
