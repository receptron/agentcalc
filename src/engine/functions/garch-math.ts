/**
 * GARCH(p, q) with a constant mean, as arch's arch_model(y, mean="Constant", vol="GARCH", p, q, dist):
 * σ²ₜ = ω + Σ αᵢ·ε²ₜ₋ᵢ + Σ βⱼ·σ²ₜ₋ⱼ with εₜ = yₜ − μ, the lags before the first point arch's backcast (an
 * exponentially weighted mean of the first squared residuals), each σ²ₜ held inside arch's variance bounds;
 * normal or standardised Student-t errors. Parameters are laid out as arch's: μ, ω, α₁…αₚ, β₁…β_q, then ν.
 */

import { logBeta } from "./special-functions";

export type GarchDistribution = "normal" | "t";
export const GARCH_DISTRIBUTIONS: readonly GarchDistribution[] = ["normal", "t"];

export interface GarchSpec {
  p: number;
  q: number;
  distribution: GarchDistribution;
}

/** The returns with what arch fixes before the search, from the residuals about their mean. */
export interface GarchData {
  returns: readonly number[];
  backcast: number;
  lower: readonly number[];
  upper: readonly number[];
}

// arch's exponential smoothing for the backcast and the variance bounds.
const DECAY = 0.94;
const SMOOTHED_SPAN = 75;
// arch's variance bounds: the smoothed variance divided and multiplied by this, the lower at least the
// sample variance over FLOOR_SHARE, the upper between 1 + the largest squared residual and CEILING_SHARE times it.
const BOUND_SHARE = 1e6;
const FLOOR_SHARE = 1e8;
const CEILING_SHARE = 1e7;
// arch's stand-in above the upper bound when the variance is infinite.
const INFINITE_EXCESS = 1000;
const LOG_TWO_PI = Math.log(2 * Math.PI);

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

export const parameterCount = (spec: GarchSpec): number => 2 + spec.p + spec.q + (spec.distribution === "t" ? 1 : 0);

/** arch's backcast: the squared residuals' mean over the first SMOOTHED_SPAN, weighted by DECAY^i. */
function backcastOf(residuals: readonly number[]): number {
  const weights = Array.from({ length: Math.min(SMOOTHED_SPAN, residuals.length) }, (_, i) => DECAY ** i);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.reduce((sum, weight, i) => sum + (residuals[i] ?? 0) ** 2 * (weight / total), 0);
}

/** The exponentially smoothed variance arch bounds each point's variance around, from the backcast. */
function smoothedVariances(residuals: readonly number[], backcast: number): number[] {
  return residuals.reduce<number[]>((smoothed, _, t) => {
    smoothed.push(t === 0 ? backcast : DECAY * (smoothed[t - 1] ?? 0) + (1 - DECAY) * (residuals[t - 1] ?? 0) ** 2);
    return smoothed;
  }, []);
}

/** The returns with arch's backcast and variance bounds, taken about the returns' mean. */
export function garchData(returns: readonly number[]): GarchData {
  const centre = mean(returns);
  const residuals = returns.map((value) => value - centre);
  const backcast = backcastOf(residuals);
  const smoothed = smoothedVariances(residuals, backcast);
  const spread = mean(residuals.map((value) => (value - mean(residuals)) ** 2));
  const least = 1 + Math.max(...residuals.map((value) => value * value));
  return {
    returns,
    backcast,
    lower: smoothed.map((value) => Math.max(value / BOUND_SHARE, spread / FLOOR_SHARE)),
    upper: smoothed.map((value) => Math.min(Math.max(value * BOUND_SHARE, least), CEILING_SHARE * least)),
  };
}

/** arch's bounds check: below the lower bound it is the bound, above the upper it grows only logarithmically. */
function bounded(variance: number, lower: number, upper: number): number {
  if (variance < lower) return lower;
  if (!(variance > upper)) return variance;
  return Number.isFinite(variance) ? upper + Math.log(variance / upper) : upper + INFINITE_EXCESS;
}

/** ω and the α and β of a parameter set. */
interface Recursion {
  omega: number;
  alphas: readonly number[];
  betas: readonly number[];
}

const recursionOf = (spec: GarchSpec, params: readonly number[]): Recursion => ({
  omega: params[1] ?? 0,
  alphas: params.slice(2, 2 + spec.p),
  betas: params.slice(2 + spec.p, 2 + spec.p + spec.q),
});

/** One step of the recursion from the squared residuals and variances so far (the backcast before the first),
 *  summed in arch's order: ω, the α terms, then the β terms. */
function nextVariance(recursion: Recursion, squares: readonly number[], variances: readonly number[], backcast: number): number {
  const t = variances.length;
  const arch = recursion.alphas.reduce((sum, alpha, i) => sum + alpha * (t - i - 1 < 0 ? backcast : (squares[t - i - 1] ?? 0)), recursion.omega);
  return recursion.betas.reduce((sum, beta, j) => sum + beta * (t - j - 1 < 0 ? backcast : (variances[t - j - 1] ?? 0)), arch);
}

/** Each point's conditional variance at a parameter set. */
export function garchVariances(spec: GarchSpec, data: GarchData, params: readonly number[]): number[] {
  const squares = data.returns.map((value) => (value - (params[0] ?? 0)) ** 2);
  const recursion = recursionOf(spec, params);
  return squares.reduce<number[]>((variances, _, t) => {
    variances.push(bounded(nextVariance(recursion, squares, variances, data.backcast), data.lower[t] ?? 0, data.upper[t] ?? 0));
    return variances;
  }, []);
}

/** Each point's log-likelihood at a parameter set, under the spec's error distribution. */
export function garchPointLikelihoods(spec: GarchSpec, data: GarchData, params: readonly number[]): number[] {
  const variances = garchVariances(spec, data, params);
  const squares = data.returns.map((value) => (value - (params[0] ?? 0)) ** 2);
  if (spec.distribution === "normal") return variances.map((variance, t) => -0.5 * (LOG_TWO_PI + Math.log(variance) + (squares[t] ?? 0) / variance));
  const freedom = params[parameterCount(spec) - 1] ?? 0;
  // ln Γ((ν+1)/2) − ln Γ(ν/2) − ½ ln(π(ν−2)), with the gammas' difference as −ln B(ν/2, ½) + ½ ln π.
  const constant = -logBeta(freedom / 2, 0.5) - 0.5 * Math.log(freedom - 2);
  return variances.map((variance, t) => constant - 0.5 * Math.log(variance) - ((freedom + 1) / 2) * Math.log1p((squares[t] ?? 0) / (variance * (freedom - 2))));
}

export const garchLogLikelihood = (spec: GarchSpec, data: GarchData, params: readonly number[]): number =>
  garchPointLikelihoods(spec, data, params).reduce((sum, value) => sum + value, 0);

/** arch's analytic forecasts of the variance 1 … horizon steps past the last point, future squared residuals their expectation. */
export function garchForecasts(spec: GarchSpec, data: GarchData, params: readonly number[], horizon: number): number[] {
  const squares = data.returns.map((value) => (value - (params[0] ?? 0)) ** 2);
  const variances = garchVariances(spec, data, params);
  const recursion = recursionOf(spec, params);
  return Array.from({ length: horizon }, () => {
    const forecast = nextVariance(recursion, squares, variances, data.backcast);
    squares.push(forecast);
    variances.push(forecast);
    return forecast;
  });
}
