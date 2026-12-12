/**
 * The starting parameters statsmodels' SARIMAX.start_params gives the likelihood search: the series (and the
 * regressors) differenced, the regression fitted by least squares, then the ARMA and the seasonal ARMA parts
 * each by conditional sum of squares (an autoregression long enough to estimate the shocks, then a regression
 * on the lags and the lagged shocks). A part that comes out non-stationary or non-invertible starts at zero.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { ArimaSpec } from "./arima-model-math";
import { dot } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { minimumNormSolution } from "./pseudo-inverse-math";
import { unconstrainStationary } from "./stationary-transform-math";

// statsmodels' floor on the starting variance.
const LEAST_VARIANCE = 1e-10;

/** The series with missing points as null, and the regressors one row per point. */
export interface ArimaData {
  observations: (number | null)[];
  regressors: Matrix;
}

/** A lag polynomial's estimable lags: every lag up to `count·step` in steps of `step`. */
interface LagSet {
  lags: number[];
  order: number;
}

const lagSet = (count: number, step: number): LagSet => ({ lags: Array.from({ length: count }, (_, i) => (i + 1) * step), order: count * step });

/** Seasonal differences, then ordinary ones; a difference touching a missing point is missing. */
function differenced<T>(values: readonly T[], spec: ArimaSpec, minus: (later: T, earlier: T) => T): T[] {
  const once = (series: T[], lag: number): T[] => series.slice(lag).map((value, i) => minus(value, series[i]));
  const seasonal = Array.from({ length: spec.seasonalD }).reduce<T[]>((series) => once(series, spec.period), [...values]);
  return Array.from({ length: spec.d }).reduce<T[]>((series) => once(series, 1), seasonal);
}

const pointMinus = (later: number | null, earlier: number | null): number | null => (later === null || earlier === null ? null : later - earlier);
const rowMinus = (later: number[], earlier: number[]): number[] => later.map((value, i) => value - (earlier[i] ?? 0));

/** Least squares by the pseudo-inverse; zeros when it cannot be had. */
function leastSquares(rows: Matrix, ys: readonly number[], width: number): number[] {
  const solved = rows.length > 0 && width > 0 ? minimumNormSolution(rows, ys) : null;
  return solved && !isSpreadsheetErrorValue(solved) ? solved : Array.from({ length: width }, () => 0);
}

/** Row t (from `first`) of the given lags of `series`, a lag before the start read as 0, as lagmat pads. */
const laggedRows = (series: readonly number[], lags: readonly number[], first: number): Matrix =>
  series.slice(first).map((_, i) => lags.map((lag) => series[first + i - lag] ?? 0));

interface PartStart {
  ar: number[];
  ma: number[];
  variance: number | null;
}

const residualsOf = (rows: Matrix, ys: readonly number[], coefficients: readonly number[]): number[] => ys.map((y, i) => y - dot(rows[i] ?? [], coefficients));

/** The shocks a long autoregression leaves, from point `long` on. */
function shocks(series: readonly number[], long: number): number[] {
  const rows = laggedRows(series, lagSet(long, 1).lags, long);
  const ys = series.slice(long);
  return residualsOf(rows, ys, leastSquares(rows, ys, long));
}

/** Conditional sum of squares for one AR and one MA lag set, as statsmodels' _conditional_sum_squares. */
function conditionalSumOfSquares(series: readonly number[], ar: LagSet, ma: LagSet): PartStart {
  if (ar.order + ma.order === 0) return { ar: [], ma: [], variance: null };
  const long = 2 * ma.order;
  const first = Math.max(long + ma.order, ar.order);
  if (series.length <= first) return tooFew(series, ar, ma);
  const shockSeries = ma.order > 0 ? shocks(series, long) : [];
  const rows = laggedRows(series, ar.lags, first).map((row, i) => row.concat(ma.lags.map((lag) => shockSeries[first - long + i - lag] ?? 0)));
  const ys = series.slice(first);
  const coefficients = leastSquares(rows, ys, ar.lags.length + ma.lags.length);
  const variance = residualVariance(residualsOf(rows, ys, coefficients), ma.lags.length, series);
  return { ar: coefficients.slice(0, ar.lags.length), ma: coefficients.slice(ar.lags.length), variance };
}

const mean = (series: readonly number[]): number => series.reduce((sum, value) => sum + value, 0) / series.length;

function populationVariance(series: readonly number[]): number {
  const centre = mean(series);
  return series.reduce((sum, value) => sum + (value - centre) ** 2, 0) / series.length;
}

/** The mean square of the residuals after the first `skip`, or the series' variance when too few are left. */
const residualVariance = (residuals: readonly number[], skip: number, series: readonly number[]): number => {
  const kept = residuals.slice(skip);
  return residuals.length > Math.max(1, skip) ? kept.reduce((sum, e) => sum + e * e, 0) / kept.length : populationVariance(series);
};

/** Too few points to estimate: zero coefficients, and the variance of the demeaned series behind 2·(MA terms) zeros. */
function tooFew(series: readonly number[], ar: LagSet, ma: LagSet): PartStart {
  const centre = mean(series);
  const padded = [...ma.lags.flatMap(() => [0, 0]), ...series.map((value) => value - centre)];
  return { ar: zeros(ar.lags.length), ma: zeros(ma.lags.length), variance: residualVariance(padded, ma.lags.length, series) };
}

const zeros = (count: number): number[] => Array.from({ length: count }, () => 0);

/** Coefficients of a polynomial 1 − Σ cᵢLⁱ (sign −1) or 1 + Σ cᵢLⁱ (sign 1) with every root outside the unit circle. */
const isInvertible = (coefficients: readonly number[], sign: number): boolean =>
  unconstrainStationary(coefficients.map((value) => -sign * value)).every(Number.isFinite);

/** A part's coefficients, or zeros when they are not stationary (AR, sign −1) or invertible (MA, sign 1). */
const admissible = (coefficients: readonly number[], sign: number): number[] =>
  isInvertible(coefficients, sign) ? [...coefficients] : zeros(coefficients.length);

/** The differenced series' known points, with the regressors' rows at the same points. */
function knownPoints(spec: ArimaSpec, data: ArimaData): { ys: number[]; rows: Matrix } {
  const series = differenced(data.observations, spec, pointMinus);
  const rows = differenced(data.regressors, spec, rowMinus);
  const known = series.flatMap((value, i) => (value === null ? [] : [i]));
  return { ys: known.map((i) => series[i] ?? 0), rows: known.map((i) => rows[i] ?? []) };
}

/** The variance when neither ARMA part gave one, as statsmodels falls back (the sum of squares itself with regressors). */
const fallbackVariance = (spec: ArimaSpec, residuals: readonly number[], points: number): number => {
  const inner = residuals.reduce((sum, e) => sum + e * e, 0);
  return spec.regressors > 0 ? inner : inner / points;
};

/** statsmodels' starting parameters, in its order. */
export function startParams(spec: ArimaSpec, data: ArimaData): number[] {
  const { ys, rows } = knownPoints(spec, data);
  const regression = spec.regressors > 0 ? leastSquares(rows, ys, spec.regressors) : [];
  const residuals = residualsOf(rows, ys, regression);
  const main = conditionalSumOfSquares(residuals, lagSet(spec.p, 1), lagSet(spec.q, 1));
  const seasonal = conditionalSumOfSquares(residuals, lagSet(spec.seasonalP, spec.period), lagSet(spec.seasonalQ, spec.period));
  const variance = main.variance ?? seasonal.variance ?? fallbackVariance(spec, residuals, data.observations.length);
  const arma = [admissible(main.ar, -1), admissible(main.ma, 1), admissible(seasonal.ar, -1), admissible(seasonal.ma, 1)];
  return [...regression, ...arma.flat(), Math.max(variance, LEAST_VARIANCE)];
}
