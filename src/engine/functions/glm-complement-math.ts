/**
 * A binomial identity fit near all its trials, fitted on its failures. A share within ulps of 1 keeps only a few
 * digits of 1 − μ, and with them of the variance μ(1 − μ) its row is weighed by; the failures' share near 0 keeps
 * every digit. Their fit is the same model reflected, μ′ = 1 − μ, so its covariance is the successes' and only the
 * coefficients map back. Pure.
 */

import { constantEntry } from "./glm-settle-math";

/** The design's first constant column and its entry, through which 1 = entry · (1/entry) enters the predictor. */
export interface ConstantColumn {
  column: number;
  entry: number;
}

/** The failure shares, from the counts, and the constant column to map back through, where some row is nearer all
 *  its trials than any row is to none; null where the successes are fitted as they are (ties included). */
export function failureSide(
  successes: readonly number[],
  trials: readonly number[],
  design: readonly (readonly number[])[],
): { failures: number[]; constant: ConstantColumn } | null {
  const constant = constantEntry(design);
  if (constant === null) return null;
  const trialsAt = (row: number): number => trials[row] ?? 1;
  const failures = successes.map((count, row) => (trialsAt(row) - count) / trialsAt(row));
  const smallest = (shares: readonly number[]): number => shares.reduce((least, share) => Math.min(least, share), Infinity);
  const nearestNone = smallest(successes.map((count, row) => count / trialsAt(row)));
  return smallest(failures) < nearestNone ? { failures, constant } : null;
}

/** The successes' coefficients from the failures': 1 − Σ xⱼβ′ⱼ with 1 = entry · (1/entry) on the constant column. */
export const successCoefficients = (failureCoefficients: readonly number[], { column, entry }: ConstantColumn): number[] =>
  failureCoefficients.map((coefficient, at) => (at === column ? 1 / entry - coefficient : -coefficient));
