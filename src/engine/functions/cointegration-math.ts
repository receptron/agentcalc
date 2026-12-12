/**
 * The Engle-Granger and Johansen cointegration tests as statsmodels runs them: `coint` (the augmented
 * Dickey-Fuller test of the residuals of y regressed on x, judged against MacKinnon's surfaces for N series)
 * and `coint_johansen` (the eigenvalues of the reduced-rank regression, with the trace and maximum-eigenvalue
 * statistics).
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { augmentedDickeyFuller, type AdfAutolag } from "./adf-math";
import { symmetricEigen } from "./eigen-math";
import { maxEigenCriticalValues, traceCriticalValues, type DetOrder } from "./johansen-critical-math";
import { cholesky } from "./linear-algebra-math";
import { fitRegression } from "./linest-math";
import { cointegrationCriticalValues, cointegrationProbability } from "./mackinnon-cointegration-math";
import type { AdfRegression } from "./mackinnon-math";
import { inverse, type Matrix } from "./matrix-math";
import { product, sharedFit, withinWork } from "./vector-autoreg-math";

// statsmodels' bound on R² past which y and x are taken as collinear and the test unreliable: 1 − 100·√ε.
const COLLINEAR_SHARE = 1 - 100 * Math.sqrt(Number.EPSILON);
const COINT_LABELS = ["Statistic", "p-value", "Critical value (1%)", "Critical value (5%)", "Critical value (10%)"];

const sumOfSquares = (values: readonly number[]): number => values.reduce((sum, value) => sum + value * value, 0);
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const columnsOf = (rows: Matrix): Matrix => (rows[0] ?? []).map((_, j) => rows.map((row) => row[j] ?? 0));
const rowsOf = columnsOf;

/** y's regression on x and the trend terms (1..n, its square): the residuals, or #NUM! when x explains y
 *  (nearly) perfectly, where statsmodels warns and reports −∞. R² is centred with a constant, as OLS's. */
function cointegratingResiduals(y: readonly number[], x: Matrix, trend: AdfRegression): number[] | SpreadsheetError {
  const time = y.map((_, i) => i + 1);
  const trendColumns = trend === "ct" ? [time] : trend === "ctt" ? [time, time.map((t) => t * t)] : [];
  const fit = fitRegression({ ys: [...y], columns: [...x, ...trendColumns], byRows: false }, trend !== "n");
  const centre = trend === "n" ? 0 : mean(y);
  const share = 1 - sumOfSquares(fit.residuals) / sumOfSquares(y.map((value) => value - centre));
  return share < COLLINEAR_SHARE ? fit.residuals : NUM_ERROR;
}

/** COINT.TEST: the statistic, p value and 1/5/10% critical values (#N/A without a constant), each beside
 *  its label. x is one column per regressor. */
export function engleGranger(
  y: readonly number[],
  x: Matrix,
  trend: AdfRegression,
  maxlag: number | null,
  autolag: AdfAutolag,
): CellValue[][] | SpreadsheetError {
  const residuals = cointegratingResiduals(y, x, trend);
  if (isSpreadsheetErrorValue(residuals)) return residuals;
  const adf = augmentedDickeyFuller(residuals, maxlag, "n", autolag);
  if (isSpreadsheetErrorValue(adf)) return adf;
  const statistic = adf[0]?.[1];
  if (typeof statistic !== "number") return NUM_ERROR;
  const series = x.length + 1;
  const critical = cointegrationCriticalValues(trend, series, y.length - 1) ?? [NA_ERROR, NA_ERROR, NA_ERROR];
  const answers = [statistic, cointegrationProbability(statistic, trend, series), ...critical];
  return COINT_LABELS.map((label, i) => [label, answers[i] ?? NUM_ERROR]);
}

/** statsmodels' detrend inside coint_johansen: each column less its fit on a polynomial in time of the
 *  order (−1 leaves it alone, 0 removes the mean, 1 a line). */
function detrended(rows: Matrix, order: DetOrder): Matrix {
  if (order === -1) return rows;
  const time = rows.map((_, i) => i);
  const columns = columnsOf(rows).map((column) => {
    if (order === 1) return fitRegression({ ys: column, columns: [time], byRows: false }, true).residuals;
    const centre = mean(column);
    return column.map((value) => value - centre);
  });
  return rowsOf(columns);
}

/** Each column of `rows` less its least-squares projection on the columns of `on`; collinear columns in
 *  `on` are #NUM!. */
function residualsOn(rows: Matrix, on: Matrix): Matrix | SpreadsheetError {
  const regressors = columnsOf(on);
  if (regressors.length === 0) return rows;
  const fit = sharedFit(regressors, columnsOf(rows));
  return fit === null ? NUM_ERROR : rowsOf(fit.residuals);
}

/** The moment matrix AᵀB / T. */
const moment = (a: Matrix, b: Matrix): Matrix => {
  const aColumns = columnsOf(a);
  const bColumns = columnsOf(b);
  return aColumns.map((left) => bColumns.map((right) => left.reduce((sum, value, t) => sum + value * (right[t] ?? 0), 0) / a.length));
};

const transposed = (matrix: Matrix): Matrix => columnsOf(matrix);

/** The differences, their k_ar_diff lags (lag 1 of every series, then lag 2 …) and the lagged levels, over
 *  the rows the lags leave, as coint_johansen lines them up. */
function johansenRegressions(levels: Matrix, lags: number, inner: DetOrder): { differences: Matrix; lagged: Matrix; levels: Matrix } {
  const changes = levels.slice(1).map((row, t) => row.map((value, j) => value - (levels[t]?.[j] ?? 0)));
  const used = changes.slice(lags);
  const lagged = used.map((_, i) => Array.from({ length: lags }, (_lag, lag) => changes[lags + i - lag - 1] ?? []).flat());
  return {
    differences: detrended(used, inner),
    lagged: lags === 0 ? used.map(() => []) : detrended(lagged, inner),
    levels: detrended(levels.slice(1, levels.length - lags), inner),
  };
}

/** The eigenvalues of S_kk⁻¹·S_k0·S_00⁻¹·S_0k, descending, through the symmetric L⁻¹·(S_k0·S_00⁻¹·S_0k)·L⁻ᵀ
 *  with S_kk = L·Lᵀ; a singular moment matrix is #NUM!. */
function reducedRankEigenvalues(r0: Matrix, rk: Matrix): number[] | SpreadsheetError {
  const s00 = inverse(moment(r0, r0));
  const factor = cholesky(moment(rk, rk));
  if (isSpreadsheetErrorValue(s00) || isSpreadsheetErrorValue(factor)) return NUM_ERROR;
  const sk0 = moment(rk, r0);
  const between = product(product(sk0, s00), transposed(sk0));
  const lowerInverse = inverse(factor);
  if (isSpreadsheetErrorValue(lowerInverse)) return NUM_ERROR;
  const reduced = product(product(lowerInverse, between), transposed(lowerInverse));
  const eigen = symmetricEigen(reduced.map((row, i) => row.map((value, j) => (value + (reduced[j]?.[i] ?? value)) / 2)));
  return isSpreadsheetErrorValue(eigen) ? NUM_ERROR : eigen.values.toReversed();
}

/** One rank's row: r, the eigenvalue, the trace statistic and its critical values, the maximum-eigenvalue
 *  statistic and its critical values. */
export interface JohansenRow {
  eigenvalue: number;
  trace: number;
  traceCritical: number[];
  maxEigen: number;
  maxEigenCritical: number[];
}

/** JOHANSEN.TEST's rows for ranks 0 … k − 1, as coint_johansen. */
export function johansen(data: Matrix, detOrder: DetOrder, lags: number): JohansenRow[] | SpreadsheetError {
  const series = data[0]?.length ?? 0;
  const inner: DetOrder = detOrder === -1 ? -1 : 0;
  const regressions = johansenRegressions(detrended(data, detOrder), lags, inner);
  const width = regressions.lagged[0]?.length ?? 0;
  if (regressions.differences.length <= series + width || !withinWork(regressions.differences.length, [width, width])) return NUM_ERROR;
  const r0 = residualsOn(regressions.differences, regressions.lagged);
  const rk = residualsOn(regressions.levels, regressions.lagged);
  if (isSpreadsheetErrorValue(r0) || isSpreadsheetErrorValue(rk)) return NUM_ERROR;
  const values = reducedRankEigenvalues(r0, rk);
  return isSpreadsheetErrorValue(values) ? values : rankRows(values, rk.length, detOrder);
}

/** Each rank's statistics from the eigenvalues over `rows` rows, with the critical values for the series left. */
function rankRows(values: readonly number[], rows: number, detOrder: DetOrder): JohansenRow[] {
  const logs = values.map((value) => Math.log(1 - value));
  return values.map((eigenvalue, rank) => ({
    eigenvalue,
    trace: -rows * logs.slice(rank).reduce((sum, value) => sum + value, 0),
    traceCritical: traceCriticalValues(values.length - rank, detOrder),
    maxEigen: -rows * (logs[rank] ?? 0),
    maxEigenCritical: maxEigenCriticalValues(values.length - rank, detOrder),
  }));
}
