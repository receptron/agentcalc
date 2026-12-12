/**
 * The local level and local linear trend models, as statsmodels' UnobservedComponents(y, "local level") and
 * (y, "local linear trend"): y_t = μ_t + ε_t, μ_(t+1) = μ_t (+ β_t) + η_t, β_(t+1) = β_t + ζ_t. The states
 * start approximately diffuse (variance 1e6) and their first points are left out of the likelihood; the
 * variances (sigma2.irregular, sigma2.level, then sigma2.trend) are fitted by maximum likelihood as squares
 * of free reals. The smoothed level (and slope) fills missing points, and the forecasts carry the level on.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { forecastPath, kalmanFilter, type Filtered, type Predicted, type StateSpace } from "./kalman-filter-math";
import { smoothedStates } from "./kalman-smoother-math";
import { identity, type Matrix } from "./matrix-math";
import { minimizeBfgs } from "./quasi-newton-math";
import { outerProductCovariance } from "./score-covariance-math";

// statsmodels' initial_variance for the approximately diffuse states.
const DIFFUSE_VARIANCE = 1e6;

export interface LevelFit {
  params: number[];
  filtered: Filtered;
  covariance: Matrix | null;
}

/** The parameter names, in statsmodels' order. */
export const levelNames = (trend: boolean): string[] => ["sigma2.irregular", "sigma2.level", ...(trend ? ["sigma2.trend"] : [])];

/** The state space of a parameter set: the level alone, or the level and its slope. */
function levelStateSpace(trend: boolean, params: readonly number[]): StateSpace {
  const [irregular = 0, level = 0, slope = 0] = params;
  if (!trend) return { transition: [{ row: 0, col: 0, value: 1 }], design: [1], stateCovariance: [[level]], obsVariance: irregular };
  const transition = [
    { row: 0, col: 0, value: 1 },
    { row: 0, col: 1, value: 1 },
    { row: 1, col: 1, value: 1 },
  ];
  return {
    transition,
    design: [1, 0],
    stateCovariance: [
      [level, 0],
      [0, slope],
    ],
    obsVariance: irregular,
  };
}

const diffuseStart = (size: number): Predicted => ({
  state: Array.from({ length: size }, () => 0),
  covariance: identity(size).map((row) => row.map((cell) => cell * DIFFUSE_VARIANCE)),
});

/** The filter at a parameter set, keeping its predictions when a smoother is to run. */
export function levelFilter(trend: boolean, observations: readonly (number | null)[], params: readonly number[], keepPredictions = false): Filtered {
  const model = levelStateSpace(trend, params);
  const size = model.design.length;
  return kalmanFilter(
    model,
    observations,
    observations.map(() => 0),
    diffuseStart(size),
    { burn: size, keepPredictions },
  );
}

/** The known points' population variance of their first differences (0 with fewer than two). */
function differenceVariance(observations: readonly (number | null)[]): number {
  const known = observations.filter((value): value is number => value !== null);
  const steps = known.slice(1).map((value, i) => value - (known[i] ?? value));
  if (steps.length === 0) return 0;
  const mean = steps.reduce((sum, value) => sum + value, 0) / steps.length;
  return steps.reduce((sum, value) => sum + (value - mean) ** 2, 0) / steps.length;
}

/** A start splitting the differences' variance between the irregular and level shocks, the slope's small. */
function startOf(trend: boolean, observations: readonly (number | null)[]): number[] {
  const spread = Math.max(differenceVariance(observations), Number.MIN_VALUE);
  const share = Math.sqrt(spread / 2);
  return [share, share, ...(trend ? [share / 10] : [])];
}

const squared = (free: readonly number[]): number[] => free.map((value) => value * value);

/** The maximum-likelihood fit; #NUM! when the search does not converge. */
export function fitLevel(trend: boolean, observations: readonly (number | null)[], meter: WorkMeter = unmetered): LevelFit | SpreadsheetError {
  const objective = (free: readonly number[]): number => -levelFilter(trend, observations, squared(free)).logLikelihood / observations.length;
  const minimum = minimizeBfgs(objective, startOf(trend, observations), meter);
  if (!minimum.converged) return NUM_ERROR;
  const params = squared(minimum.point);
  const pointLikelihoods = (at: readonly number[]): number[] =>
    at.every((value) => value >= 0) ? levelFilter(trend, observations, at).pointLikelihoods : observations.map(() => Number.NaN);
  return { params, filtered: levelFilter(trend, observations, params, true), covariance: outerProductCovariance(pointLikelihoods, params) };
}

/** Each point's smoothed level (and slope). */
export const smoothedLevel = (trend: boolean, params: readonly number[], filtered: Filtered): number[][] =>
  smoothedStates(levelStateSpace(trend, params), filtered);

/** The mean and variance of the next `horizon` observations. */
export const levelForecasts = (trend: boolean, params: readonly number[], filtered: Filtered, horizon: number): { mean: number; variance: number }[] =>
  forecastPath(
    levelStateSpace(trend, params),
    filtered.next,
    Array.from({ length: horizon }, () => 0),
  );
