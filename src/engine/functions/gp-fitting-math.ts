/**
 * The hyperparameters left out, fitted as scikit-learn's GaussianProcessRegressor fits them with its default
 * optimizer: the log marginal likelihood maximised over their logs, each within (1e-5, 1e5), from 1, with no
 * restarts. The search is the engine's bounded quasi-Newton, as scikit-learn's is L-BFGS-B. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { quasiNewton } from "./bounded-quasi-newton-math";
import type { KernelSettings } from "./gp-kernel-math";
import { gpFit, type GpFit } from "./gp-regression-math";
import type { Matrix } from "./matrix-math";

export type Adjustable = "amplitude" | "lengthScale" | "shape" | "noise";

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
// Evaluations of the likelihood the search may spend; scikit-learn's own limit (15000 iterations) is not met in practice.
const EVALUATIONS = 2000;

const withLogs = (held: HeldSettings, logs: readonly number[]): KernelSettings =>
  held.free.reduce<KernelSettings>((settings, name, i) => ({ ...settings, [name]: Math.exp(logs[i] ?? START_LOG) }), held.settings);

/** −log marginal likelihood at the logs; +∞ where the covariance is not positive definite, as scikit-learn's −∞ likelihood. */
const negativeLikelihood =
  (held: HeldSettings, points: Matrix, values: readonly number[]) =>
  (logs: number[]): number => {
    const fit = gpFit(withLogs(held, logs), points, values);
    return isSpreadsheetErrorValue(fit) ? Infinity : -fit.logMarginalLikelihood;
  };

/** The fit with every free hyperparameter at the search's maximum of the likelihood; the given ones as held. */
export function gpFitted(held: HeldSettings, points: Matrix, values: readonly number[]): GpFit | SpreadsheetError {
  if (held.free.length === 0) return gpFit(held.settings, points, values);
  const bounds = { lower: held.free.map(() => Math.log(LOWER_BOUND)), upper: held.free.map(() => Math.log(UPPER_BOUND)) };
  const start = held.free.map(() => START_LOG);
  const search = quasiNewton(negativeLikelihood(held, points, values), start, { evaluations: EVALUATIONS, bounds });
  return gpFit(withLogs(held, search.x), points, values);
}
