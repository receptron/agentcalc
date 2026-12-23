/**
 * The state-space form statsmodels' SARIMAX (and so its ARIMA) gives a regression with seasonal ARIMA errors:
 * the differencing kept in the state rather than applied to the data, the ARMA part in Harvey's companion
 * form after the seasonal and non-seasonal polynomials are multiplied out, the regressors (trend columns
 * first) as the observation's intercept. The differencing states start approximately diffuse (variance 1e6)
 * and their first points are left out of the likelihood; the ARMA states start at their stationary covariance.
 */

import type { Matrix } from "./matrix-math";
import type { Predicted, SparseEntry, StateSpace } from "./kalman-filter-math";
import { discreteLyapunov } from "./lyapunov-math";

/** The orders of ARIMA(p,d,q)(P,D,Q,s) and the number of regressor columns (trend columns included). */
export interface ArimaSpec {
  p: number;
  d: number;
  q: number;
  seasonalP: number;
  seasonalD: number;
  seasonalQ: number;
  period: number;
  regressors: number;
}

/** The parameters in statsmodels' order: regressors, ar, ma, seasonal ar, seasonal ma, then sigma2. */
export interface ArimaParams {
  regression: number[];
  ar: number[];
  ma: number[];
  seasonalAr: number[];
  seasonalMa: number[];
  variance: number;
}

/** A model ready for the filter: the state space, its start, and how many points to leave out of the likelihood. */
export interface ArimaStateSpace {
  model: StateSpace;
  start: Predicted;
  burn: number;
}

// statsmodels' initial_variance for the approximately diffuse states.
const DIFFUSE_VARIANCE = 1e6;

/** The number of parameters, sigma2 included. */
export const parameterCount = (spec: ArimaSpec): number => spec.regressors + spec.p + spec.q + spec.seasonalP + spec.seasonalQ + 1;

/** The flat parameter list split into its parts. */
export function splitParams(spec: ArimaSpec, flat: readonly number[]): ArimaParams {
  const sizes = [spec.regressors, spec.p, spec.q, spec.seasonalP, spec.seasonalQ];
  const offsetOf = (index: number): number => sizes.slice(0, index).reduce((sum, size) => sum + size, 0);
  const part = (index: number): number[] => flat.slice(offsetOf(index), offsetOf(index + 1));
  return { regression: part(0), ar: part(1), ma: part(2), seasonalAr: part(3), seasonalMa: part(4), variance: flat[flat.length - 1] ?? 0 };
}

/** The states the differencing keeps. */
export const differencingStates = (spec: ArimaSpec): number => spec.d + spec.period * spec.seasonalD;

/** The ARMA states: max(p + P·s, q + Q·s + 1). */
export const armaStates = (spec: ArimaSpec): number => Math.max(spec.p + spec.seasonalP * spec.period, spec.q + spec.seasonalQ * spec.period + 1);

/** 1 + Σ sign·cᵢ·L^(i·step), as a coefficient list. */
function lagPolynomial(coefficients: readonly number[], step: number, sign: number): number[] {
  const out = Array.from({ length: coefficients.length * step + 1 }, () => 0);
  out[0] = 1;
  coefficients.forEach((value, i) => (out[(i + 1) * step] = sign * value));
  return out;
}

function convolved(left: readonly number[], right: readonly number[]): number[] {
  const out = Array.from({ length: left.length + right.length - 1 }, () => 0);
  left.forEach((a, i) => right.forEach((b, j) => (out[i + j] = (out[i + j] ?? 0) + a * b)));
  return out;
}

/** The multiplied-out AR coefficients φ(L)Φ(Lˢ) = 1 − Σ rᵢLⁱ, as r₁ … r_(p+Ps). */
export function reducedAr(spec: ArimaSpec, params: ArimaParams): number[] {
  return convolved(lagPolynomial(params.ar, 1, -1), lagPolynomial(params.seasonalAr, spec.period, -1))
    .slice(1)
    .map((value) => -value);
}

/** The multiplied-out MA coefficients θ(L)Θ(Lˢ) = 1 + Σ mᵢLⁱ, as m₁ … m_(q+Qs). */
export const reducedMa = (spec: ArimaSpec, params: ArimaParams): number[] =>
  convolved(lagPolynomial(params.ma, 1, 1), lagPolynomial(params.seasonalMa, spec.period, 1)).slice(1);

/** The design row: the differencing states that sum to the level, then the first ARMA state. */
function designRow(spec: ArimaSpec): number[] {
  const seasonalBlock = [...Array.from({ length: spec.period - 1 }, () => 0), 1];
  const seasonal = Array.from({ length: spec.seasonalD }, () => seasonalBlock).flat();
  return [...Array.from({ length: spec.d }, () => 1), ...seasonal, 1, ...Array.from({ length: armaStates(spec) - 1 }, () => 0)];
}

/** The companion block of the ARMA states: the AR coefficients down the first column, ones above the diagonal. */
function companionEntries(offset: number, order: number, ar: readonly number[]): SparseEntry[] {
  const shift = Array.from({ length: order - 1 }, (_, i) => ({ row: offset + i, col: offset + i + 1, value: 1 }));
  return [...ar.map((value, i) => ({ row: offset + i, col: offset, value })), ...shift];
}

/** Each seasonal differencing block: a rotation of the season's states, fed by the block after it and the ARMA state. */
function seasonalEntries(spec: ArimaSpec): SparseEntry[] {
  const s = spec.period;
  const diffStates = differencingStates(spec);
  return Array.from({ length: spec.seasonalD }, (_, block) => {
    const start = spec.d + block * s;
    const rotation = Array.from({ length: s - 1 }, (_cell, i) => ({ row: start + i + 1, col: start + i, value: 1 }));
    const next = block < spec.seasonalD - 1 ? [{ row: start, col: start + 2 * s - 1, value: 1 }] : [];
    return [...rotation, { row: start, col: start + s - 1, value: 1 }, ...next, { row: start, col: diffStates, value: 1 }];
  }).flat();
}

/** The ordinary differencing states: an upper triangle of ones, fed by every seasonal block and the ARMA state. */
function differencingEntries(spec: ArimaSpec): SparseEntry[] {
  const diffStates = differencingStates(spec);
  return Array.from({ length: spec.d }, (_, row) => [
    ...Array.from({ length: spec.d - row }, (_cell, i) => ({ row, col: row + i, value: 1 })),
    ...Array.from({ length: spec.seasonalD }, (_cell, block) => ({ row, col: spec.d + block * spec.period + spec.period - 1, value: 1 })),
    { row, col: diffStates, value: 1 },
  ]).flat();
}

/** sigma2·R·Rᵀ, R the selection column: 1 at the first ARMA state, then the MA coefficients. */
function stateCovariance(size: number, offset: number, ma: readonly number[], variance: number): Matrix {
  const selection = Array.from({ length: size }, (_, i) => (i === offset ? 1 : (ma[i - offset - 1] ?? 0)));
  return selection.map((left) => selection.map((right) => variance * left * right));
}

/** The ARMA block of the transition as a dense matrix, for the stationary start. */
const denseBlock = (entries: readonly SparseEntry[], offset: number, size: number): Matrix => {
  const out = Array.from({ length: size }, () => Array.from({ length: size }, () => 0));
  entries.forEach(({ row, col, value }) => {
    const target = out[row - offset];
    if (target && col >= offset && col - offset < size) target[col - offset] = (target[col - offset] ?? 0) + value;
  });
  return out;
};

/** The start: diffuse differencing states, the ARMA states at their stationary covariance; null when that does not exist. */
function startOf(model: StateSpace, offset: number, order: number): Predicted | null {
  const block = (matrix: Matrix): Matrix => matrix.slice(offset, offset + order).map((row) => row.slice(offset, offset + order));
  const stationary = discreteLyapunov(denseBlock(model.transition, offset, order), block(model.stateCovariance));
  if (!stationary) return null;
  const size = offset + order;
  const covariance = Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (_cell, j) => (i < offset ? (i === j ? DIFFUSE_VARIANCE : 0) : (stationary[i - offset]?.[j - offset] ?? 0))),
  );
  return { state: Array.from({ length: size }, () => 0), covariance };
}

/** The state space of a parameter set, or null when its AR part is not stationary. */
export function arimaStateSpace(spec: ArimaSpec, params: ArimaParams): ArimaStateSpace | null {
  const offset = differencingStates(spec);
  const order = armaStates(spec);
  const transition = [...differencingEntries(spec), ...seasonalEntries(spec), ...companionEntries(offset, order, reducedAr(spec, params))];
  const model: StateSpace = {
    transition,
    design: designRow(spec),
    stateCovariance: stateCovariance(offset + order, offset, reducedMa(spec, params), params.variance),
    obsVariance: 0,
  };
  const start = startOf(model, offset, order);
  return start && { model, start, burn: offset };
}
