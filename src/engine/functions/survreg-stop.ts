/**
 * SURVREG's Newton stop and identification test, both free of the parameterisation Newton runs in. Pure.
 *
 * The stop: a step is done when it moves every parameter by at most a small share of that parameter's standard
 * error. LOGIT's stop compares a step with max(1, |θ|), so a fit whose parameters are far below 1 (a covariate
 * standardised far out, c tiny) stops after one step wherever it is.
 *
 * Identification: Newton runs in θ = (b, b₀, c) on log times less their line, where b and c can be near collinear
 * only because the line was taken out (a censored subject far out pins b + c·τ, not b). The variance-inflation test
 * is taken on θ, and, where no preparation passes it, on the reported parameters φ = (b/c, b₀/c, −log c), which
 * the line only translates: inflation in θ alone means the answer cancels against the line, so it costs digits
 * (the log-likelihood to about ε times the cancelled terms) and is taken only where nothing better is identified.
 */

import { identified } from "./logit-math";
import type { Matrix } from "./matrix-math";

// A share of each standard error far below what any answer is read to, and above the rounding of a Newton step.
export const ERROR_SHARE = 1e-9;

/** Whether every |step_j| is within ERROR_SHARE of √covariance_jj; false where a variance is not positive. */
export const withinErrors = (step: readonly number[], _theta: readonly number[], covariance: Matrix): boolean =>
  step.every((change, j) => {
    const variance = covariance[j]?.[j] ?? Number.NaN;
    return variance > 0 && Math.abs(change) <= ERROR_SHARE * Math.sqrt(variance);
  });

/** outer·inner·outerᵀ. */
export const sandwich = (outer: Matrix, inner: Matrix): Matrix =>
  outer.map((left) => outer.map((right) => left.reduce((sum, a, j) => sum + a * (inner[j] ?? []).reduce((part, b, h) => part + b * (right[h] ?? 0), 0), 0)));

const transposed = (matrix: Matrix): Matrix => matrix.map((row, j) => row.map((_, h) => matrix[h]?.[j] ?? 0));

/** ∂φ/∂θ for φ = (b/c, b₀/c, −log c) at θ = (b, b₀, c). */
export function reportedJacobian(theta: readonly number[]): Matrix {
  const last = theta.length - 1;
  const c = theta[last] ?? 0;
  return theta.map((_, j) =>
    theta.map((_value, h) => {
      if (j === last) return h === last ? -1 / c : 0;
      if (h === last) return -(theta[j] ?? 0) / (c * c);
      return j === h ? 1 / c : 0;
    }),
  );
}

/** ∂θ/∂φ at θ, the inverse of reportedJacobian: θ_j = φ_j·c and c = e^(−φ_last). */
function parameterJacobian(theta: readonly number[]): Matrix {
  const last = theta.length - 1;
  const c = theta[last] ?? 0;
  return theta.map((_, j) =>
    theta.map((_value, h) => {
      if (h === last) return -(j === last ? c : (theta[j] ?? 0));
      return j === h ? c : 0;
    }),
  );
}

/** LOGIT's identification test, taken on the reported parameters at θ. */
export const identifiedAsReported = (information: Matrix, covariance: Matrix, theta: readonly number[]): boolean =>
  identified(sandwich(transposed(parameterJacobian(theta)), information), sandwich(reportedJacobian(theta), covariance));

/** Whether a maximum is identified, from the information and its inverse at θ. */
export type IdentificationTest = (information: Matrix, covariance: Matrix, theta: readonly number[]) => boolean;

/** LOGIT's identification test, taken on θ itself. */
export const identifiedAsRun: IdentificationTest = (information, covariance) => identified(information, covariance);

/** The tests in the order a fit is accepted by: first identified in θ, where the answer carries no cancellation
 *  against the line, and only where no preparation gives that, identified as reported. */
export const IDENTIFICATION_TESTS: readonly IdentificationTest[] = [identifiedAsRun, identifiedAsReported];
