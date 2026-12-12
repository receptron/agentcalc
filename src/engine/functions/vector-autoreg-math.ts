/**
 * A vector autoregression as statsmodels' `VAR(data).fit(lags, trend)` estimates it: each series regressed by
 * least squares on the deterministic terms and the last `lags` values of every series, with the lag order
 * chosen, when asked, as `select_order` chooses it; and its forecasts and orthogonalised impulse responses.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { normalUpperTail } from "./distribution-math";
import { cholesky } from "./linear-algebra-math";
import { orthogonalise, unitUpperInverse } from "./linest-math";
import { determinant, identity, type Matrix } from "./matrix-math";
import { dot, projectedOut } from "./projection";
import { roundHalfEven } from "./sample-math";

export type VarTrend = "n" | "c" | "ct" | "ctt";
export const VAR_TRENDS: readonly VarTrend[] = ["c", "n", "ct", "ctt"];
export type LagCriterion = "aic" | "bic";
export const LAG_CRITERIA: readonly LagCriterion[] = ["aic", "bic"];

// statsmodels' default most lags for select_order: 12·(n/100)^¼, rounded half to even.
const DEFAULT_LAGS_SCALE = 12;
const DEFAULT_LAGS_BASE = 100;
const DEFAULT_LAGS_POWER = 0.25;
const TREND_NAMES = ["const", "trend", "trend**2"];
// The most least-squares work one answer may do, counted as rows × regressors² per design orthogonalised;
// past it the answer is #NUM! rather than holding the calculation.
const WORK_LIMIT = 2e8;

/** The work of orthogonalising designs of `rows` rows by each of `widths` columns. */
const workOf = (rows: number, widths: readonly number[]): number => widths.reduce((sum, width) => sum + rows * width * width, 0);

/** Whether orthogonalising designs of `rows` rows by each of `widths` columns stays within WORK_LIMIT. */
export const withinWork = (rows: number, widths: readonly number[]): boolean => workOf(rows, widths) <= WORK_LIMIT;

/** One fitted VAR: per equation (series) its coefficients and residuals, in the regressors' order. */
export interface VarFit {
  lags: number;
  trend: VarTrend;
  /** coefficients[e][r]: equation e, regressor r (trend terms, then L1.y1 … L1.yk, L2.y1 …). */
  coefficients: Matrix;
  /** (ZᵀZ)⁻¹ᵢᵢ for each regressor. */
  inverseDiagonal: number[];
  /** The residuals' cross products over the rows used. */
  crossProducts: Matrix;
  rows: number;
}

const trendCount = (trend: VarTrend): number => (trend === "n" ? 0 : trend.length);

/** The deterministic terms at time t (counted from 1): 1, t, t². */
const trendTerms = (trend: VarTrend, time: number): number[] => [1, time, time * time].slice(0, trendCount(trend));

/** statsmodels' regressor names: const, trend, trend**2, then L1.y1 … Lp.yk. */
export function regressorNames(seriesNames: readonly string[], lags: number, trend: VarTrend): string[] {
  const lagged = Array.from({ length: lags }, (_, lag) => seriesNames.map((name) => `L${lag + 1}.${name}`)).flat();
  return [...TREND_NAMES.slice(0, trendCount(trend)), ...lagged];
}

/** The regressors of the observation at row `at`, its time counted from `start`. */
function regressorRow(data: Matrix, at: number, lags: number, trend: VarTrend, start: number): number[] {
  const lagged = Array.from({ length: lags }, (_, lag) => data[at - lag - 1] ?? []).flat();
  return [...trendTerms(trend, at - start + 1), ...lagged];
}

/** Every series regressed on one design, orthogonalised once: the coefficients, residuals and (ZᵀZ)⁻¹ᵢᵢ;
 *  null when a column is collinear with those before it. */
export function sharedFit(columns: Matrix, responses: Matrix): { coefficients: Matrix; residuals: Matrix; inverseDiagonal: number[] } | null {
  const { basis, squaredLengths, r, kept } = orthogonalise(columns, false);
  if (!kept.every(Boolean)) return null;
  const inverse = unitUpperInverse(r);
  const projections = responses.map((ys) => projectedOut(basis, squaredLengths, ys));
  // (ZᵀZ)⁻¹ = R⁻¹·D⁻¹·R⁻ᵀ, D the basis' squared lengths.
  const inverseDiagonal = inverse.map((row) => row.reduce((sum, value, i) => sum + (value * value) / (squaredLengths[i] ?? 1), 0));
  return {
    coefficients: projections.map(({ shares }) => inverse.map((row) => dot(row, shares))),
    residuals: projections.map(({ residual }) => residual),
    inverseDiagonal,
  };
}

/** The least-squares fit over the rows from `start + lags`; regressors that cannot be told apart, no
 *  residual degree of freedom (statsmodels' residual covariance is then NaN), or a fit past WORK_LIMIT is #NUM!. */
export function fitVar(data: Matrix, lags: number, trend: VarTrend, start = 0): VarFit | SpreadsheetError {
  const series = data[0]?.length ?? 0;
  const used = Array.from({ length: Math.max(data.length - start - lags, 0) }, (_, i) => start + lags + i);
  const width = series * lags + trendCount(trend);
  if (used.length - width <= 0 || !withinWork(used.length, [width])) return NUM_ERROR;
  const design = used.map((at) => regressorRow(data, at, lags, trend, start));
  const columns = Array.from({ length: width }, (_, r) => design.map((row) => row[r] ?? 0));
  const responses = Array.from({ length: series }, (_, e) => used.map((at) => data[at]?.[e] ?? 0));
  const shared = sharedFit(columns, responses);
  if (shared === null) return NUM_ERROR;
  const crossProducts = shared.residuals.map((left) => shared.residuals.map((right) => dot(left, right)));
  return { lags, trend, coefficients: shared.coefficients, inverseDiagonal: shared.inverseDiagonal, crossProducts, rows: used.length };
}

/** The residual covariance with statsmodels' degrees-of-freedom correction (sigma_u). */
export const residualCovariance = (fit: VarFit, series: number): Matrix => {
  const freedom = fit.rows - (series * fit.lags + trendCount(fit.trend));
  return fit.crossProducts.map((row) => row.map((value) => value / freedom));
};

/** Per equation, each coefficient's standard error, t statistic and two-sided normal p value. */
export function coefficientTests(fit: VarFit, series: number): { error: number; t: number; p: number }[][] {
  const covariance = residualCovariance(fit, series);
  return fit.coefficients.map((row, e) =>
    row.map((coefficient, r) => {
      const error = Math.sqrt((covariance[e]?.[e] ?? 0) * (fit.inverseDiagonal[r] ?? 0));
      const t = coefficient / error;
      return { error, t, p: 2 * normalUpperTail(Math.abs(t)) };
    }),
  );
}

/** statsmodels' information criterion for lag selection: log det of the maximum-likelihood residual
 *  covariance plus the penalty on lags·k² + k·(trend terms) free parameters. */
function criterion(fit: VarFit, series: number, which: LagCriterion): number | SpreadsheetError {
  const det = determinant(fit.crossProducts.map((row) => row.map((value) => value / fit.rows)));
  if (isSpreadsheetErrorValue(det) || !(det > 0)) return NUM_ERROR;
  const free = fit.lags * series * series + series * trendCount(fit.trend);
  return Math.log(det) + ((which === "aic" ? 2 : Math.log(fit.rows)) / fit.rows) * free;
}

/** The most lags select_order may try: its default, at most what the rows allow (#NUM! past that). */
export function mostLags(points: number, series: number, asked: number | null): number | SpreadsheetError {
  const estimable = Math.floor((points - series - 1) / (1 + series));
  if (asked !== null) return asked <= estimable ? asked : NUM_ERROR;
  const fallback = Math.min(roundHalfEven(DEFAULT_LAGS_SCALE * (points / DEFAULT_LAGS_BASE) ** DEFAULT_LAGS_POWER), estimable);
  return fallback >= 0 ? fallback : NUM_ERROR;
}

/** The lag order fit(ic=…) uses: the least criterion among 0 … most, each fitted with a constant over the
 *  rows the most lags leave (the first on a tie), as select_order. */
export function selectedLags(data: Matrix, which: LagCriterion, asked: number | null): number | SpreadsheetError {
  const series = data[0]?.length ?? 0;
  const most = mostLags(data.length, series, asked);
  if (isSpreadsheetErrorValue(most)) return most;
  if (
    !withinWork(
      data.length - most,
      Array.from({ length: most + 1 }, (_, lags) => series * lags + 1),
    )
  )
    return NUM_ERROR;
  const values = Array.from({ length: most + 1 }, (_, lags) => {
    const fit = fitVar(data, lags, "c", most - lags);
    return isSpreadsheetErrorValue(fit) ? fit : criterion(fit, series, which);
  });
  const failed = values.find(isSpreadsheetErrorValue);
  if (failed) return failed;
  const criteria = values.filter((value): value is number => typeof value === "number");
  return criteria.reduce((best, value, lags) => (value < (criteria[best] ?? Infinity) ? lags : best), 0);
}

/** The forecasts `horizon` steps past the data, each step's lags from the data or earlier forecasts. */
export function varForecasts(fit: VarFit, data: Matrix, horizon: number): Matrix {
  const path = [...data];
  Array.from({ length: horizon }).forEach(() => {
    const regressors = regressorRow(path, path.length, fit.lags, fit.trend, 0);
    path.push(fit.coefficients.map((row) => row.reduce((sum, coefficient, r) => sum + coefficient * (regressors[r] ?? 0), 0)));
  });
  return path.slice(data.length);
}

export const product = (left: Matrix, right: Matrix): Matrix =>
  left.map((row) => (right[0] ?? []).map((_, j) => row.reduce((sum, value, k) => sum + value * (right[k]?.[j] ?? 0), 0)));

/** The lag-l coefficient matrix Aₗ: Aₗ[e][v] the effect of series v's lag l on equation e. */
const lagMatrix = (fit: VarFit, series: number, lag: number): Matrix =>
  fit.coefficients.map((row) => row.slice(trendCount(fit.trend) + (lag - 1) * series, trendCount(fit.trend) + lag * series));

/** The orthogonalised impulse responses Φᵢ·P for periods 0 … horizon, Φ the moving-average coefficients and
 *  P the lower Cholesky factor of sigma_u: [period][response][impulse]. No lags, or a covariance that is not
 *  positive definite, is #NUM!. */
export function orthogonalResponses(fit: VarFit, series: number, horizon: number): Matrix[] | SpreadsheetError {
  if (fit.lags === 0) return NUM_ERROR;
  const factor = cholesky(residualCovariance(fit, series));
  if (isSpreadsheetErrorValue(factor)) return NUM_ERROR;
  const lagged = Array.from({ length: fit.lags }, (_, lag) => lagMatrix(fit, series, lag + 1));
  const moving: Matrix[] = [identity(series)];
  Array.from({ length: horizon }, (_, step) => step + 1).forEach((step) => {
    const terms = lagged.slice(0, step).map((coefficients, lag) => product(moving[step - lag - 1] ?? [], coefficients));
    moving.push(terms.reduce((sum, term) => sum.map((row, i) => row.map((value, j) => value + (term[i]?.[j] ?? 0)))));
  });
  return moving.map((coefficients) => product(coefficients, factor));
}
