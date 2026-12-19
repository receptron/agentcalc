/**
 * The hyperparameters left out, fitted as scikit-learn's GaussianProcessRegressor fits them with its default
 * optimizer: the log marginal likelihood maximised over their logs with its analytic gradient, each within
 * (1e-5, 1e5), from 1, with no restarts. The engine's projected BFGS first stops where scipy's L-BFGS-B rules stop
 * it. From there it goes on without ftol, restarting its curvature where a learned step stalls, until the projected
 * gradient is within gtol or a line search or its budgets end it; this second search takes the rational quadratic
 * in its log1p form, whose rounding α does not amplify. The best point it evaluated replaces the first stop only
 * where its likelihood there is higher by more than both points' rounding. Where the point kept still has its
 * projected gradient past gtol, coordinate steps each rising past rounding take over, until none does. Where maxima
 * nearly tie, the search can end at either. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { covarianceGradients } from "./gp-kernel-gradient-math";
import type { Adjustable, CorrelationForm, KernelSettings } from "./gp-kernel-math";
import { gpFit, likelihoodGradient, type GpFit } from "./gp-regression-math";
import type { Matrix } from "./matrix-math";
import type { Box } from "./nelder-mead-math";
import { trackingBest, type Evaluated } from "./best-evaluation-math";
import { isTrustworthyGain, log1pLikelihood, measuredLikelihood, type MeasuredLikelihood } from "./likelihood-rounding-math";
import { isStationary, projectedBfgs, type StopRule, type ValueAndGradient } from "./projected-bfgs-math";
import { risingStep, type Likelihoods } from "./rising-step-math";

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
// On a flat ridge ftol, and a step learned curvature shrinks to nothing, stopped the search with the likelihood
// still rising, by up to whole units.
export const TO_THE_GRADIENT: StopRule = { decreaseTolerance: 0, freshAfterStall: true };
// A cap on the coordinate rounds, bounding their work; each round raises the likelihood past its rounding.
const POLISH_ROUNDS = 200;

const withLogs = (held: HeldSettings, logs: readonly number[]): KernelSettings =>
  held.free.reduce<KernelSettings>((settings, name, i) => ({ ...settings, [name]: Math.exp(logs[i] ?? START_LOG) }), held.settings);

/** −log marginal likelihood at the logs and its gradient, in the given form; +∞ with a zero gradient where the
 *  covariance is not positive definite, as scikit-learn's objective answers there. */
export const negativeLikelihood =
  (held: HeldSettings, points: Matrix, values: readonly number[], form: CorrelationForm = "power form") =>
  (logs: number[]): ValueAndGradient => {
    const settings = withLogs(held, logs);
    const fit = gpFit(settings, points, values, form);
    if (isSpreadsheetErrorValue(fit)) return { value: Infinity, gradient: logs.map(() => 0) };
    const gradient = likelihoodGradient(fit, covarianceGradients(settings, points, held.free, form));
    return { value: -fit.logMarginalLikelihood, gradient: gradient.map((slope) => -slope) };
  };

/** scikit-learn's bounds on each free hyperparameter, in the logs the search runs on. */
export const fittingBox = (held: HeldSettings): Box => ({
  lower: held.free.map(() => Math.log(LOWER_BOUND)),
  upper: held.free.map(() => Math.log(UPPER_BOUND)),
});

/** scikit-learn's start for each free hyperparameter, in its log. */
export const fittingStart = (held: HeldSettings): number[] => held.free.map(() => START_LOG);

/** The likelihood at some logs, in the log1p form, with its rounding. */
type Measure = (logs: readonly number[]) => MeasuredLikelihood | null;

/** The search past scipy's stop: the log1p form's objective, its likelihood alone and with its rounding, the box. */
interface Continuation {
  objective: (logs: number[]) => ValueAndGradient;
  likelihoods: Likelihoods;
  box: Box;
}

/** The candidate's logs where its likelihood beats the incumbent's past rounding, else the incumbent's; both values
 *  in the log1p form. */
function trustedLogs(measure: Measure, incumbent: Evaluated, candidate: Evaluated): readonly number[] {
  if (!(candidate.value < incumbent.value)) return incumbent.x;
  return isTrustworthyGain(measure(candidate.x), measure(incumbent.x)) ? candidate.x : incumbent.x;
}

/** From `logs`, coordinate steps each rising past rounding, until the projected gradient is within gtol, no step
 *  rises so, or the rounds run out. */
function polished(continuation: Continuation, logs: readonly number[], roundsLeft: number): readonly number[] {
  const { objective, likelihoods, box } = continuation;
  if (roundsLeft === 0 || isStationary({ x: logs, gradient: objective([...logs]).gradient }, box)) return logs;
  const next = risingStep(logs, box, likelihoods);
  return next === null ? logs : polished(continuation, next, roundsLeft - 1);
}

/** The fit with every free hyperparameter where the searches settle; the given ones as held. */
export function gpFitted(held: HeldSettings, points: Matrix, values: readonly number[]): GpFit | SpreadsheetError {
  if (held.free.length === 0) return gpFit(held.settings, points, values);
  const box = fittingBox(held);
  const scipyStop = projectedBfgs(negativeLikelihood(held, points, values), fittingStart(held), box);
  const objective = negativeLikelihood(held, points, values, "log1p form");
  const measure: Measure = (logs) => measuredLikelihood(withLogs(held, logs), points, values);
  const value = (logs: readonly number[]): number => log1pLikelihood(withLogs(held, logs), points, values);
  const incumbent = { x: scipyStop.x, value: objective([...scipyStop.x]).value };
  const tracked = trackingBest(objective, incumbent);
  projectedBfgs(tracked.watched, [...scipyStop.x], box, TO_THE_GRADIENT);
  const trusted = trustedLogs(measure, incumbent, tracked.best());
  return gpFit(withLogs(held, polished({ objective, likelihoods: { value, measure }, box }, trusted, POLISH_ROUNDS)), points, values);
}
