/**
 * GAUSSIAN.MIXTURE's fit: scikit-learn 1.10.0's GaussianMixture(n_components=k, covariance_type, init_params="kmeans",
 * n_init=1, random_state=seed) with its other settings at their defaults. The start is KMeans(k, n_init=1) on the
 * centred rows with the same random stream; EM then runs from the one-hot labels until the mean log-likelihood moves
 * by less than tol, and a last E-step gives the labels and probabilities. Pure: rows and a word stream in.
 */

import { kMeansPlusPlus, lloyd } from "./kmeans-math";
import { dot } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { numpyMean, numpySum } from "./numpy-sum";
import { estimateCovariances, logDeterminants, precisionCholesky, squaredDistances, type CovarianceType } from "./gaussian-mixture-covariance-math";

// GaussianMixture's tol and max_iter; KMeans's tol, scaled by the rows' mean variance.
const EM_TOLERANCE = 1e-3;
export const EM_ITERATIONS = 100;
const KMEANS_TOLERANCE = 1e-4;
// _estimate_gaussian_parameters adds 10 ε to each component's weight sum, so an empty one divides safely.
const NK_FLOOR = 10 * Number.EPSILON;
const LOG_TWO_PI = Math.log(2 * Math.PI);

export interface MixtureFit {
  weights: number[];
  means: Matrix;
  covariances: Matrix;
  /** rows × k: each row's weighted log-probability under each component, after the fit. */
  weighted: Matrix;
  converged: boolean;
  iterations: number;
}

interface Parameters {
  weights: number[];
  means: Matrix;
  covariances: Matrix;
  factors: Matrix;
}

/** The rows less their column means, and KMeans's tolerance from them (tol × the mean squared norm ÷ width). */
function centred(rows: Matrix): { rows: Matrix; tolerance: number } {
  const width = rows[0]?.length ?? 0;
  const mean = Array.from({ length: width }, (_, c) => rows.reduce((sum, row) => sum + (row[c] ?? 0), 0) / rows.length);
  const shifted = rows.map((row) => row.map((value, c) => value - (mean[c] ?? 0)));
  return { rows: shifted, tolerance: (KMEANS_TOLERANCE * numpyMean(shifted.map((row) => dot(row, row)))) / width };
}

/** The one-hot responsibilities of KMeans's labels on the centred rows. */
function kMeansStart(rows: Matrix, count: number, nextWord: () => number): Matrix {
  const shifted = centred(rows);
  const { labels } = lloyd(shifted.rows, kMeansPlusPlus(shifted.rows, count, nextWord), { tolerance: shifted.tolerance, sklearnEmpty: true });
  return labels.map((label) => Array.from({ length: count }, (_, k) => (k === label ? 1 : 0)));
}

/** The M-step's estimates from responsibilities, the weights still the raw sums; undefined for an ill-defined covariance. */
function estimated(x: Matrix, resp: Matrix, type: CovarianceType): Parameters | undefined {
  const count = resp[0]?.length ?? 0;
  const nk = Array.from({ length: count }, (_, k) => resp.reduce((sum, row) => sum + (row[k] ?? 0), 0) + NK_FLOOR);
  const width = x[0]?.length ?? 0;
  const means = nk.map((total, k) => Array.from({ length: width }, (_, c) => resp.reduce((sum, row, i) => sum + (row[k] ?? 0) * (x[i]?.[c] ?? 0), 0) / total));
  const covariances = estimateCovariances(type, { x, resp, nk, means });
  const factors = precisionCholesky(type, covariances, width);
  return factors && { weights: nk, means, covariances, factors };
}

/** Each row's log-probability under each component plus the log of its weight. */
function weightedLogProbabilities(x: Matrix, parameters: Parameters, type: CovarianceType): Matrix {
  const width = x[0]?.length ?? 0;
  const logDets = logDeterminants(type, parameters.factors, parameters.means.length, width);
  const distances = squaredDistances(type, x, parameters.means, parameters.factors);
  return distances.map((row) => row.map((distance, k) => -0.5 * (width * LOG_TWO_PI + distance) + (logDets[k] ?? 0) + Math.log(parameters.weights[k] ?? 0)));
}

/** scikit-learn's _logsumexp: log1p of the others' share over the m largest, plus log m and the largest. */
export function logSumExp(values: readonly number[]): number {
  const top = values.reduce((best, value) => Math.max(best, value), -Infinity);
  const tops = values.filter((value) => value === top).length;
  const shift = Number.isFinite(top) ? top : 0;
  const rest = numpySum(values.map((value) => (value === top ? 0 : Math.exp(value - shift))));
  return Math.log1p(rest === 0 ? rest : rest / tops) + Math.log(tops) + top;
}

interface EStep {
  meanLogLikelihood: number;
  resp: Matrix;
  weighted: Matrix;
}

/** The E-step: the mean log-likelihood and the responsibilities. */
function eStep(x: Matrix, parameters: Parameters, type: CovarianceType): EStep {
  const weighted = weightedLogProbabilities(x, parameters, type);
  const norms = weighted.map(logSumExp);
  const resp = weighted.map((row, i) => row.map((value) => Math.exp(value - (norms[i] ?? 0))));
  return { meanLogLikelihood: numpyMean(norms), resp, weighted };
}

/** The M-step: the estimates with the weights normalised to sum to 1. */
function mStep(x: Matrix, resp: Matrix, type: CovarianceType): Parameters | undefined {
  const next = estimated(x, resp, type);
  if (!next) return undefined;
  const total = next.weights.reduce((sum, value) => sum + value, 0);
  return { ...next, weights: next.weights.map((value) => value / total) };
}

interface EmState {
  parameters: Parameters;
  bound: number;
  converged: boolean;
  iterations: number;
  failed: boolean;
}

/** One EM iteration: E then M, convergence judged on the change of the E-step's mean log-likelihood. */
function emIteration(x: Matrix, state: EmState, type: CovarianceType): EmState {
  const e = eStep(x, state.parameters, type);
  const parameters = mStep(x, e.resp, type);
  if (!parameters) return { ...state, failed: true };
  const converged = Math.abs(e.meanLogLikelihood - state.bound) < EM_TOLERANCE;
  return { parameters, bound: e.meanLogLikelihood, converged, iterations: state.iterations + 1, failed: false };
}

/** The mixture fitted from the k-means start in at most `iterations` EM steps (max_iter); undefined when a covariance
 *  is ill-defined at any step. */
export function fitMixture(rows: Matrix, count: number, type: CovarianceType, nextWord: () => number, iterations = EM_ITERATIONS): MixtureFit | undefined {
  const start = estimated(rows, kMeansStart(rows, count, nextWord), type);
  if (!start) return undefined;
  const initial = { ...start, weights: start.weights.map((value) => value / rows.length) };
  const state: EmState = { parameters: initial, bound: -Infinity, converged: false, iterations: 0, failed: false };
  Array.from({ length: iterations }).some(() => {
    Object.assign(state, emIteration(rows, state, type));
    return state.failed || state.converged;
  });
  if (state.failed) return undefined;
  const { weights, means, covariances } = state.parameters;
  const { weighted } = eStep(rows, state.parameters, type);
  return { weights, means, covariances, weighted, converged: state.converged, iterations: state.iterations };
}
