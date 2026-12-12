/**
 * ARIMA by exact maximum likelihood, as statsmodels' ARIMA(...).fit(): the likelihood from the Kalman filter
 * over the state space arima-model-math.ts builds, searched over free reals that the stationarity transform
 * maps to stationary AR and invertible MA polynomials (sigma2 as a square), from statsmodels' starting
 * parameters, with the covariance of the estimates statsmodels' default "opg".
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { arimaStateSpace, armaStates, differencingStates, splitParams, type ArimaParams, type ArimaSpec } from "./arima-model-math";
import { startParams, type ArimaData } from "./arima-start-math";
import { forecastPath, kalmanFilter, type Filtered } from "./kalman-filter-math";
import { dot } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { minimizeBfgs } from "./quasi-newton-math";
import { outerProductCovariance } from "./score-covariance-math";
import { constrainStationary, unconstrainStationary } from "./stationary-transform-math";

export interface ArimaFit {
  params: number[];
  filtered: Filtered;
  /** The covariance of the estimates, null when the score's outer product is singular. */
  covariance: Matrix | null;
}

const negated = (values: readonly number[]): number[] => values.map((value) => -value);

/** The parameters, flattened in statsmodels' order. */
const flattened = (params: ArimaParams): number[] => [
  ...params.regression,
  ...params.ar,
  ...params.ma,
  ...params.seasonalAr,
  ...params.seasonalMa,
  params.variance,
];

/** Free reals to parameters, as SARIMAX.transform_params. */
export function constrained(spec: ArimaSpec, free: readonly number[]): number[] {
  const parts = splitParams(spec, free);
  return flattened({
    regression: parts.regression,
    ar: constrainStationary(parts.ar),
    ma: negated(constrainStationary(parts.ma)),
    seasonalAr: constrainStationary(parts.seasonalAr),
    seasonalMa: negated(constrainStationary(parts.seasonalMa)),
    variance: parts.variance * parts.variance,
  });
}

/** Parameters to free reals, as SARIMAX.untransform_params. */
export function unconstrained(spec: ArimaSpec, params: readonly number[]): number[] {
  const parts = splitParams(spec, params);
  return flattened({
    regression: parts.regression,
    ar: unconstrainStationary(parts.ar),
    ma: unconstrainStationary(negated(parts.ma)),
    seasonalAr: unconstrainStationary(parts.seasonalAr),
    seasonalMa: unconstrainStationary(negated(parts.seasonalMa)),
    variance: Math.sqrt(parts.variance),
  });
}

/** Each point's regression intercept. */
const interceptsOf = (spec: ArimaSpec, regressors: Matrix, params: readonly number[]): number[] =>
  regressors.map((row) => dot(row, splitParams(spec, params).regression));

/** The filter at a parameter set, null when its AR part is not stationary. */
export function arimaFilter(spec: ArimaSpec, data: ArimaData, params: readonly number[]): Filtered | null {
  const space = arimaStateSpace(spec, splitParams(spec, params));
  if (!space) return null;
  return kalmanFilter(space.model, data.observations, interceptsOf(spec, data.regressors, params), space.start, { burn: space.burn });
}

// The most work a search may do, counted as points × states² per likelihood evaluation (each filter step
// updates a states × states covariance); past it the objective is NaN and the search stops unconverged.
const WORK_BUDGET = 2e9;

/** The negative mean log-likelihood statsmodels minimises, over free reals, within WORK_BUDGET. */
function objectiveOf(spec: ArimaSpec, data: ArimaData): (free: readonly number[]) => number {
  const states = differencingStates(spec) + armaStates(spec);
  const perEvaluation = data.observations.length * states * states;
  const spent = { work: 0 };
  return (free) => {
    spent.work += perEvaluation;
    if (spent.work > WORK_BUDGET) return Number.NaN;
    const filtered = arimaFilter(spec, data, constrained(spec, free));
    return filtered ? -filtered.logLikelihood / data.observations.length : Number.NaN;
  };
}

/** Each point's log-likelihood at a parameter set, NaN when the filter cannot run there. */
const pointLikelihoodsAt =
  (spec: ArimaSpec, data: ArimaData) =>
  (params: readonly number[]): number[] =>
    arimaFilter(spec, data, params)?.pointLikelihoods ?? data.observations.map(() => Number.NaN);

/** The maximum-likelihood fit; #NUM! when the search does not converge. */
export function fitArima(spec: ArimaSpec, data: ArimaData, meter: WorkMeter = unmetered): ArimaFit | SpreadsheetError {
  const minimum = minimizeBfgs(objectiveOf(spec, data), unconstrained(spec, startParams(spec, data)), meter);
  if (!minimum.converged) return NUM_ERROR;
  const params = constrained(spec, minimum.point);
  const filtered = arimaFilter(spec, data, params);
  if (!filtered) return NUM_ERROR;
  return { params, filtered, covariance: outerProductCovariance(pointLikelihoodsAt(spec, data), params) };
}

/** The mean and variance of the next forecasts at a parameter set, given the regressors past the last point. */
export function arimaForecasts(spec: ArimaSpec, data: ArimaData, params: readonly number[], future: Matrix): { mean: number; variance: number }[] | null {
  const space = arimaStateSpace(spec, splitParams(spec, params));
  if (!space) return null;
  const filtered = kalmanFilter(space.model, data.observations, interceptsOf(spec, data.regressors, params), space.start, { burn: space.burn });
  return forecastPath(space.model, filtered.next, interceptsOf(spec, future, params));
}
