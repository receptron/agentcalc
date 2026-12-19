/**
 * Gaussian process regression with fixed hyperparameters, as scikit-learn 1.10.0's
 * GaussianProcessRegressor(kernel, optimizer=None, normalize_y=True) fits and predicts: y standardised,
 * the training covariance plus 1e-10 on its diagonal factored by Cholesky, then the predictive mean and
 * standard deviation at new points and the log marginal likelihood. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { crossCovariance, ownVariance, trainingCovariance, type CorrelationForm, type KernelSettings } from "./gp-kernel-math";
import { cholesky, dot } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { numpyMean, numpyStd, numpySum } from "./numpy-sum";
import { choleskySolved, forwardSubstituted } from "./triangular-solve-math";

// GaussianProcessRegressor's default alpha, added to the training covariance's diagonal.
const JITTER = 1e-10;
const HALF = 0.5;

export interface GpFit {
  settings: KernelSettings;
  points: Matrix;
  lower: Matrix;
  weights: number[];
  mean: number;
  spread: number;
  logMarginalLikelihood: number;
}

export interface GpPrediction {
  mean: number;
  deviation: number;
}

/** y's mean and spread as normalize_y takes them: numpy's mean and population std, a spread of exactly 0 taken as
 *  1 (_handle_zeros_in_scale on the scalar spread of one target; its 10ε cut applies to arrays only). */
function standardisation(values: readonly number[]): { mean: number; spread: number } {
  const spread = numpyStd(values);
  return { mean: numpyMean(values), spread: spread === 0 ? 1 : spread };
}

/** −½ yᵀα − Σ log Lᵢᵢ − n/2 · log 2π on the standardised y; the log sum in numpy's pairwise order, since the
 *  terms can nearly cancel and then the order decides the answer. */
const logMarginalLikelihood = (lower: Matrix, standardised: readonly number[], weights: readonly number[]): number =>
  -HALF * dot(standardised, weights) - numpySum(lower.map((row, i) => Math.log(row[i] ?? 0))) - (lower.length / 2) * Math.log(2 * Math.PI);

/** The fit through the training points; #NUM! when the covariance is not positive definite, y's mean is not
 *  finite or its spread is not a number. A spread whose squares overflow is infinite, as numpy's is: where each
 *  y minus the mean stays finite, y standardises to 0, the log marginal likelihood stays finite and the
 *  predictions are not numbers, as in scikit-learn; where one overflows, the likelihood is not a number too. */
export function gpFit(settings: KernelSettings, points: Matrix, values: readonly number[], form: CorrelationForm = "power form"): GpFit | SpreadsheetError {
  const { mean, spread } = standardisation(values);
  if (!Number.isFinite(mean) || Number.isNaN(spread)) return NUM_ERROR;
  const standardised = values.map((value) => (value - mean) / spread);
  const covariance = trainingCovariance(settings, points, form).map((row, i) => row.map((value, j) => (i === j ? value + JITTER : value)));
  const lower = cholesky(covariance);
  if (isSpreadsheetErrorValue(lower)) return NUM_ERROR;
  const weights = choleskySolved(lower, standardised);
  return { settings, points, lower, weights, mean, spread, logMarginalLikelihood: logMarginalLikelihood(lower, standardised, weights) };
}

/** K⁻¹, a column at a time from the Cholesky factor, as scikit-learn's cho_solve on the identity. */
export const inverseOf = (lower: Matrix): Matrix =>
  lower.map((_row, column) =>
    choleskySolved(
      lower,
      lower.map((_other, row) => (row === column ? 1 : 0)),
    ),
  );

/** The log marginal likelihood's derivative along each of `gradients` (d K / d log θ): ½ tr((ααᵀ − K⁻¹) dK), as
 *  scikit-learn's log_marginal_likelihood(eval_gradient=True) computes it. */
export function likelihoodGradient(fit: GpFit, gradients: readonly Matrix[]): number[] {
  const inverse = inverseOf(fit.lower);
  const inner = fit.weights.map((left, i) => fit.weights.map((right, j) => left * right - (inverse[i]?.[j] ?? 0)));
  return gradients.map((gradient) => HALF * inner.reduce((sum, row, i) => sum + row.reduce((part, value, j) => part + value * (gradient[j]?.[i] ?? 0), 0), 0));
}

/** The predictive mean and standard deviation at each asked point, one point at a time so the memory is the
 *  training points', not asked × training; a variance rounding below 0 is 0, as scikit-learn clips it. */
export function gpPredictions(fit: GpFit, asked: Matrix): GpPrediction[] {
  const own = ownVariance(fit.settings);
  return asked.map((point) => {
    const row = crossCovariance(fit.settings, [point], fit.points)[0] ?? [];
    const reach = forwardSubstituted(fit.lower, row);
    const variance = Math.max(own - dot(reach, reach), 0);
    return { mean: fit.spread * dot(row, fit.weights) + fit.mean, deviation: Math.sqrt(variance * fit.spread ** 2) };
  });
}
