/**
 * AUTOREG's rules: an autoregression fitted by conditional least squares, as statsmodels' AutoReg fits it.
 * Each value from the lags-th on is regressed on the deterministic terms (a constant for "c", the time index
 * t, counted from 1, for "t") and the lags values before it, by LINEST's own least squares; the forecasts run
 * the fitted recursion past the last value, each feeding the next.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fitRegression } from "./linest-math";
import { minimumNormSolution } from "./pseudo-inverse-math";

export const AUTOREG_TRENDS = ["c", "n", "ct", "t"] as const;

export type AutoregTrend = (typeof AUTOREG_TRENDS)[number];

/** A fit: the coefficients in statsmodels' order (const, trend, then y.L1 … y.Lp) with their names. */
interface AutoregFit {
  names: string[];
  coefficients: number[];
  lags: number;
  trend: AutoregTrend;
}

const hasConstant = (trend: AutoregTrend): boolean => trend.includes("c");
const hasTimeTrend = (trend: AutoregTrend): boolean => trend.includes("t");
const trendNames = (trend: AutoregTrend): string[] => [...(hasConstant(trend) ? ["const"] : []), ...(hasTimeTrend(trend) ? ["trend"] : [])];
const lagNames = (lags: number): string[] => Array.from({ length: lags }, (_, offset) => `y.L${offset + 1}`);

/** The values `offset` steps back from each one regressed, those from the lags-th on. */
const laggedColumn = (values: readonly number[], lags: number, offset: number): number[] => values.slice(lags - offset, values.length - offset);

/** The regressors besides the constant, one column each: the time index, then each lag. */
function designColumns(values: readonly number[], lags: number, trend: AutoregTrend): number[][] {
  const rows = values.length - lags;
  const times = hasTimeTrend(trend) ? [Array.from({ length: rows }, (_, row) => lags + row + 1)] : [];
  return [...times, ...Array.from({ length: lags }, (_, offset) => laggedColumn(values, lags, offset + 1))];
}

/** The coefficients, constant first, by LINEST's least squares; when a column adds nothing to the others,
 *  the minimum-norm solution statsmodels' pseudo-inverse answers. */
function coefficientsOf(ys: number[], columns: number[][], withConstant: boolean): number[] | SpreadsheetError {
  const fit = fitRegression({ ys, columns, byRows: false }, withConstant);
  if (fit.kept.every(Boolean)) return [...(withConstant ? [fit.intercept] : []), ...fit.coefficients];
  const rows = ys.map((_, row) => [...(withConstant ? [1] : []), ...columns.map((column) => column[row] ?? 0)]);
  return minimumNormSolution(rows, ys);
}

/** The fit of `values` on `lags` lags and the trend; #NUM! when the rows left are fewer than the terms. With
 *  no term at all every forecast is 0, as statsmodels answers. */
export function fitAutoregression(values: readonly number[], lags: number, trend: AutoregTrend): AutoregFit | SpreadsheetError {
  // Checked before any name or column is built, so a lag count far past the series costs nothing.
  if (values.length === 0 || values.length - lags < trendNames(trend).length + lags) return NUM_ERROR;
  const names = [...trendNames(trend), ...lagNames(lags)];
  if (names.length === 0) return { names, coefficients: [], lags, trend };
  const coefficients = coefficientsOf(values.slice(lags), designColumns(values, lags, trend), hasConstant(trend));
  return isSpreadsheetErrorValue(coefficients) ? coefficients : { names, coefficients, lags, trend };
}

/** The fitted mean of the value at `time` (counted from 1) given the series so far. */
function nextValue({ coefficients, lags, trend }: AutoregFit, series: readonly number[], time: number): number {
  const deterministic = [...(hasConstant(trend) ? [1] : []), ...(hasTimeTrend(trend) ? [time] : [])];
  const regressors = [...deterministic, ...Array.from({ length: lags }, (_, offset) => series[series.length - 1 - offset] ?? 0)];
  return regressors.reduce((sum, value, index) => sum + value * (coefficients[index] ?? 0), 0);
}

/** The next `horizon` forecasts after `values`, each made from those before it. */
export function forecasts(fit: AutoregFit, values: readonly number[], horizon: number): number[] {
  const series = [...values];
  Array.from({ length: horizon }).forEach(() => series.push(nextValue(fit, series, series.length + 1)));
  return series.slice(values.length);
}

/** AUTOREG's table: each coefficient beside its name, then each forecast beside "forecast 1", "forecast 2", …. */
export const autoregTable = (fit: AutoregFit, ahead: readonly number[]): CellValue[][] => [
  ...fit.names.map((name, index): CellValue[] => [name, fit.coefficients[index] ?? 0]),
  ...ahead.map((value, index): CellValue[] => [`forecast ${index + 1}`, value]),
];
