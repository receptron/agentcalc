/**
 * AUTOREG's rules: an autoregression fitted by conditional least squares, as statsmodels' AutoReg fits it.
 * Each value from the lags-th on is regressed on the deterministic terms (a constant for "c", the time index
 * t, counted from 1, for "t") and the lags values before it, by LINEST's own least squares; the forecasts run
 * the fitted recursion past the last value, each feeding the next.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fitRegression } from "./linest-math";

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

/** The fit of `values` on `lags` lags and the trend; #NUM! when the rows left are fewer than the terms, there is
 *  no term at all, or a column the others already explain (a constant series with a constant and a lag), where
 *  statsmodels answers a pseudo-inverse's minimum-norm fit. */
export function fitAutoregression(values: readonly number[], lags: number, trend: AutoregTrend): AutoregFit | SpreadsheetError {
  const terms = trendNames(trend).length + lags;
  // Checked before any column is built, so a lag count far past the series costs nothing.
  if (terms === 0 || values.length - lags < terms) return NUM_ERROR;
  const names = [...trendNames(trend), ...lagNames(lags)];
  const ys = values.slice(lags);
  const times = hasTimeTrend(trend) ? [ys.map((_, row) => lags + row + 1)] : [];
  const columns = [...times, ...Array.from({ length: lags }, (_, offset) => laggedColumn(values, lags, offset + 1))];
  const fit = fitRegression({ ys, columns, byRows: false }, hasConstant(trend));
  if (!fit.kept.every(Boolean)) return NUM_ERROR;
  const coefficients = [...(hasConstant(trend) ? [fit.intercept] : []), ...fit.coefficients];
  return { names, coefficients, lags, trend };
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
