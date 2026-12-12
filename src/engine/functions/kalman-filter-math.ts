/**
 * The Kalman filter for a state-space model with one observation per point, as statsmodels' KalmanFilter runs
 * it (conventional filtering, the predicted covariance made symmetric at each step): the log-likelihood from
 * the `burn`-th point on, each point's one-step forecast error and its variance, and the state predicted past
 * the last point. A missing point (null) moves the state on without an update and adds nothing to the
 * likelihood, as statsmodels treats NaN. Covariances are kept as flat row-major arrays, since the filter runs
 * once per likelihood evaluation of a fit.
 */

import type { Matrix } from "./matrix-math";

/** One nonzero entry of a sparse transition matrix. */
export interface SparseEntry {
  row: number;
  col: number;
  value: number;
}

/** y_t = design·α_t + intercept_t + ε_t (variance obsVariance); α_{t+1} = transition·α_t + η_t (covariance stateCovariance). */
export interface StateSpace {
  transition: SparseEntry[];
  design: number[];
  stateCovariance: Matrix;
  obsVariance: number;
}

/** The state's mean and covariance predicted for one point. */
export interface Predicted {
  state: number[];
  covariance: Matrix;
}

/** What the filter keeps of each point, and the prediction past the last. */
export interface Filtered {
  logLikelihood: number;
  /** Each point's log-likelihood, 0 for a missing or burned point, as statsmodels' loglikeobs. */
  pointLikelihoods: number[];
  /** Each point's one-step forecast error, null where the point is missing. */
  errors: (number | null)[];
  variances: number[];
  /** Each point's prediction, kept only when asked for (a smoother needs them). */
  predictions: Predicted[];
  next: Predicted;
}

const LOG_TWO_PI = Math.log(2 * Math.PI);

/** A prediction in flat form: the covariance row-major in a Float64Array of size². */
interface FlatPrediction {
  state: Float64Array;
  covariance: Float64Array;
  /** The covariance no longer changes across an observed point, so the next one reuses it. */
  steady: boolean;
}

// An observed point that changes no covariance entry by more than this share of the largest leaves the filter
// in its steady state; the covariance is then reused rather than recomputed, which changes nothing past rounding.
const STEADY_SHARE = Number.EPSILON;

/** The model in flat form. */
interface FlatModel {
  size: number;
  transition: readonly SparseEntry[];
  design: Float64Array;
  stateCovariance: Float64Array;
  obsVariance: number;
}

const flatMatrix = (matrix: Matrix, size: number): Float64Array =>
  Float64Array.from({ length: size * size }, (_, at) => matrix[Math.floor(at / size)]?.[at % size] ?? 0);
const asMatrix = (flat: Float64Array, size: number): Matrix =>
  Array.from({ length: size }, (_, row) => Array.from(flat.subarray(row * size, (row + 1) * size)));

function flatModel(model: StateSpace): FlatModel {
  const size = model.design.length;
  return {
    size,
    transition: model.transition,
    design: Float64Array.from(model.design),
    stateCovariance: flatMatrix(model.stateCovariance, size),
    obsVariance: model.obsVariance,
  };
}

const flatPrediction = (predicted: Predicted, size: number): FlatPrediction => ({
  state: Float64Array.from(predicted.state),
  covariance: flatMatrix(predicted.covariance, size),
  steady: false,
});
const asPredicted = (flat: FlatPrediction, size: number): Predicted => ({ state: Array.from(flat.state), covariance: asMatrix(flat.covariance, size) });

/** transition·vector. */
function transitionTimes(model: FlatModel, vector: Float64Array): Float64Array {
  const out = new Float64Array(model.size);
  model.transition.forEach(({ row, col, value }) => (out[row] = (out[row] ?? 0) + value * (vector[col] ?? 0)));
  return out;
}

/** transition·covariance·transitionᵀ + stateCovariance, made symmetric. */
function propagated(model: FlatModel, covariance: Float64Array): Float64Array {
  const k = model.size;
  const half = new Float64Array(k * k);
  model.transition.forEach(({ row, col, value }) => {
    for (let j = 0; j < k; j++) half[row * k + j] = (half[row * k + j] ?? 0) + value * (covariance[col * k + j] ?? 0);
  });
  const full = new Float64Array(k * k);
  model.transition.forEach(({ row, col, value }) => {
    for (let i = 0; i < k; i++) full[i * k + row] = (full[i * k + row] ?? 0) + value * (half[i * k + col] ?? 0);
  });
  return symmetrisedPlus(full, model.stateCovariance, k);
}

/** (M + Mᵀ)/2 + Q. */
function symmetrisedPlus(matrix: Float64Array, added: Float64Array, k: number): Float64Array {
  const out = new Float64Array(k * k);
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < k; j++) out[i * k + j] = ((matrix[i * k + j] ?? 0) + (matrix[j * k + i] ?? 0)) / 2 + (added[i * k + j] ?? 0);
  }
  return out;
}

const dotProduct = (left: ArrayLike<number>, right: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < left.length; i++) sum += (left[i] ?? 0) * (right[i] ?? 0);
  return sum;
};

/** covariance·designᵀ. */
function covarianceDesign(model: FlatModel, covariance: Float64Array): Float64Array {
  const k = model.size;
  return Float64Array.from({ length: k }, (_, i) => dotProduct(covariance.subarray(i * k, (i + 1) * k), model.design));
}

interface Forecast {
  mean: number;
  variance: number;
  gainBase: Float64Array;
}

/** The forecast of the next observation from a prediction: its mean before the intercept, and its variance. */
function observationForecast(model: FlatModel, predicted: FlatPrediction): Forecast {
  const gainBase = covarianceDesign(model, predicted.covariance);
  return { mean: dotProduct(model.design, predicted.state), variance: dotProduct(model.design, gainBase) + model.obsVariance, gainBase };
}

/** The prediction for the point after one observed with forecast error `error`. */
function updated(model: FlatModel, predicted: FlatPrediction, error: number, forecast: Forecast): FlatPrediction {
  const k = model.size;
  const { gainBase, variance } = forecast;
  const state = transitionTimes(
    model,
    predicted.state.map((value, i) => value + ((gainBase[i] ?? 0) * error) / variance),
  );
  if (predicted.steady) return { state, covariance: predicted.covariance, steady: true };
  const filtered = predicted.covariance.map((cell, at) => cell - ((gainBase[Math.floor(at / k)] ?? 0) * (gainBase[at % k] ?? 0)) / variance);
  const covariance = propagated(model, filtered);
  return { state, covariance, steady: isUnchanged(predicted.covariance, covariance) };
}

/** No entry moved by more than STEADY_SHARE of the largest. */
function isUnchanged(before: Float64Array, after: Float64Array): boolean {
  const scale = after.reduce((most, cell) => Math.max(most, Math.abs(cell)), 0);
  return before.every((cell, at) => Math.abs(cell - (after[at] ?? 0)) <= STEADY_SHARE * scale);
}

/** The prediction for the point after a missing one. */
const passedOver = (model: FlatModel, predicted: FlatPrediction): FlatPrediction => ({
  state: transitionTimes(model, predicted.state),
  covariance: propagated(model, predicted.covariance),
  steady: false,
});

interface Step {
  error: number | null;
  variance: number;
  likelihood: number;
  next: FlatPrediction;
}

/** One point through the filter: missing (null) or observed with its intercept. */
function filterStep(model: FlatModel, predicted: FlatPrediction, observation: number | null, intercept: number): Step {
  const forecast = observationForecast(model, predicted);
  if (observation === null) return { error: null, variance: forecast.variance, likelihood: 0, next: passedOver(model, predicted) };
  const error = observation - forecast.mean - intercept;
  const likelihood = -0.5 * (LOG_TWO_PI + Math.log(forecast.variance) + (error * error) / forecast.variance);
  return { error, variance: forecast.variance, likelihood, next: updated(model, predicted, error, forecast) };
}

/** The filter over every point from the initial prediction; the likelihood counts the points from `burn` on. */
export function kalmanFilter(
  model: StateSpace,
  observations: readonly (number | null)[],
  intercepts: readonly number[],
  start: Predicted,
  options: { burn: number; keepPredictions?: boolean },
): Filtered {
  const flat = flatModel(model);
  const out: Filtered = { logLikelihood: 0, pointLikelihoods: [], errors: [], variances: [], predictions: [], next: start };
  const last = observations.reduce(
    (predicted, observation, t) => {
      const step = filterStep(flat, predicted, observation, intercepts[t] ?? 0);
      if (options.keepPredictions) out.predictions.push(asPredicted(predicted, flat.size));
      recorded(out, step, t >= options.burn);
      return step.next;
    },
    flatPrediction(start, flat.size),
  );
  out.next = asPredicted(last, flat.size);
  return out;
}

/** A step's error, variance and log-likelihood kept, the likelihood counted only past the burn. */
function recorded(out: Filtered, step: Step, counts: boolean): void {
  const counted = counts ? step.likelihood : 0;
  out.pointLikelihoods.push(counted);
  out.logLikelihood += counted;
  out.errors.push(step.error);
  out.variances.push(step.variance);
}

/** The mean and variance of each of the next observations from the prediction past the last point, one per intercept. */
export function forecastPath(model: StateSpace, next: Predicted, intercepts: readonly number[]): { mean: number; variance: number }[] {
  const flat = flatModel(model);
  const out: { mean: number; variance: number }[] = [];
  intercepts.reduce(
    (predicted, intercept) => {
      const forecast = observationForecast(flat, predicted);
      out.push({ mean: forecast.mean + intercept, variance: forecast.variance });
      return passedOver(flat, predicted);
    },
    flatPrediction(next, flat.size),
  );
  return out;
}
