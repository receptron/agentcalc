/**
 * The hyperparameters left out, fitted as scikit-learn's GaussianProcessRegressor fits them with its default
 * optimizer: the log marginal likelihood maximised over their logs with its analytic gradient, each within
 * (1e-5, 1e5), from 1, with no restarts, stopping where scipy's L-BFGS-B stops. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { covarianceGradients } from "./gp-kernel-gradient-math";
import type { Adjustable, KernelSettings } from "./gp-kernel-math";
import { gpFit, likelihoodGradient, type GpFit } from "./gp-regression-math";
import type { Matrix } from "./matrix-math";
import type { Box } from "./nelder-mead-math";
import { projectedBfgs, type ValueAndGradient } from "./projected-bfgs-math";

/** The settings with the given hyperparameters in place, and the names of those left out to fit, in
 *  scikit-learn's theta order. */
export interface HeldSettings {
  settings: KernelSettings;
  free: readonly Adjustable[];
}

// scikit-learn's default bounds for every adjustable hyperparameter.
const LOWER_BOUND = 1e-5;
const UPPER_BOUND = 1e5;
// scikit-learn's default start: every hyperparameter 1, its log 0.
const START_LOG = 0;

const withLogs = (held: HeldSettings, logs: readonly number[]): KernelSettings =>
  held.free.reduce<KernelSettings>((settings, name, i) => ({ ...settings, [name]: Math.exp(logs[i] ?? START_LOG) }), held.settings);

/** −log marginal likelihood at the logs and its gradient; +∞ with a zero gradient where the covariance is not
 *  positive definite, as scikit-learn's objective answers there. */
export const negativeLikelihood =
  (held: HeldSettings, points: Matrix, values: readonly number[]) =>
  (logs: number[]): ValueAndGradient => {
    const settings = withLogs(held, logs);
    const fit = gpFit(settings, points, values);
    if (isSpreadsheetErrorValue(fit)) return { value: Infinity, gradient: logs.map(() => 0) };
    const gradient = likelihoodGradient(fit, covarianceGradients(settings, points, held.free));
    return { value: -fit.logMarginalLikelihood, gradient: gradient.map((slope) => -slope) };
  };

/** scikit-learn's bounds on each free hyperparameter, in the logs the search runs on. */
export const fittingBox = (held: HeldSettings): Box => ({
  lower: held.free.map(() => Math.log(LOWER_BOUND)),
  upper: held.free.map(() => Math.log(UPPER_BOUND)),
});

/** scikit-learn's start for each free hyperparameter, in its log. */
export const fittingStart = (held: HeldSettings): number[] => held.free.map(() => START_LOG);

/** The fit with every free hyperparameter where the search stops; the given ones as held. */
export function gpFitted(held: HeldSettings, points: Matrix, values: readonly number[]): GpFit | SpreadsheetError {
  if (held.free.length === 0) return gpFit(held.settings, points, values);
  const search = projectedBfgs(negativeLikelihood(held, points, values), fittingStart(held), fittingBox(held));
  return gpFit(withLogs(held, search.x), points, values);
}
