/**
 * ARIMA, ARIMA.FILTER and STATESPACE.LEVEL: not Excel or Google Sheets functions; statsmodels' ARIMA (exact
 * likelihood through the state-space form and the Kalman filter, with seasonal terms and regressors) and its
 * UnobservedComponents local level and local linear trend. The series is one row or one column; a blank or
 * #N/A point is missing and the filter steps over it. The rules live in the arima-*-math.ts files,
 * kalman-filter-math.ts and statespace-level-math.ts.
 */

import { fitsInSheet } from "../cellArray";
import { functionRegistry, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { holdsNumber } from "../numericCoercion";
import type { CellValue, FormulaValue } from "../types";
import {
  arimaSpecOf,
  defaultTrend,
  enoughPoints,
  horizonOf,
  leastPoints,
  MAX_POINTS,
  ordersOf,
  seriesPoints,
  trendAllowed,
  trendNames,
  TRENDS,
  withTrend,
  type Trend,
} from "./arima-args-math";
import { arimaForecasts, fitArima, type ArimaFit } from "./arima-fit-math";
import { differencingStates, parameterCount, type ArimaSpec } from "./arima-model-math";
import type { ArimaData } from "./arima-start-math";
import { arimaNames, forecastTable, residualCells, summaryTable, type FitSummary } from "./arima-table-math";
import type { Matrix } from "./matrix-math";
import { lineWithMissingArg } from "./series-fill";
import { allRead, isLeftOut, numberCellsArg, optionalNumberArg, referenceSize, tableArg, type Read } from "./table-args";
import { isLineShape } from "./lineReference";
import { alongSeries } from "./time-series";
import { wordArg } from "./wordArg";

const ORDER_LENGTH = 3;
const SEASONAL_LENGTH = 4;
const NO_SEASON = [0, 0, 0, 0];
const DEFAULT_HORIZON = 1;
const PARTS = ["summary", "forecast", "residuals"] as const;
type Part = (typeof PARTS)[number];

/** The series' points, how many places it has, and whether it lies in a row. A series that `longLinePoints` reads has a
 *  count and no points: every reader refuses it by its length or its missing places. */
export interface Points {
  values: (number | null)[];
  count: number;
  isRow: boolean;
}

/** A reference to a line of more than `longest` places that are not all kept, checked over its stored cells alone;
 *  null for any other argument, and for a sheet whose places not kept are not blank. */
function longLinePoints(args: string[], context: FunctionContext, longest: number): Read<Points> | null {
  const arg = args[0]?.trim() ?? "";
  const size = referenceSize(arg);
  if (!size || (size.rows > 1 && size.columns > 1) || size.rows * size.columns <= longest) return null;
  const stored = context.getSparseRangeValues?.(arg);
  if (!stored || stored.fillers || stored.size <= longest || stored.places.length === stored.size) return null;
  if (!isLineShape(stored.size, stored.columns)) return null;
  const kept = seriesPoints(stored.values);
  return isSpreadsheetErrorValue(kept) ? kept : { values: [], count: stored.size, isRow: stored.columns > 1 };
}

/** The series at the first argument; one that `longLinePoints` reads is not laid out. */
export function pointsArg(args: string[], context: FunctionContext, longest = MAX_POINTS): Read<Points> {
  const long = longLinePoints(args, context, longest);
  if (long) return long;
  const line = lineWithMissingArg(args, context, 0);
  if (isSpreadsheetErrorValue(line)) return line;
  const values = seriesPoints(line.cells);
  return isSpreadsheetErrorValue(values) ? values : { values, count: values.length, isRow: line.isRow };
}

/** The series with every point a number: a blank or #N/A point is #VALUE!. */
export function completePointsArg(args: string[], context: FunctionContext): Read<number[]> {
  const points = pointsArg(args, context);
  if (isSpreadsheetErrorValue(points)) return points;
  const values = points.values.filter((value): value is number => value !== null);
  return values.length === points.count ? values : VALUE_ERROR;
}

/** Whole orders at `at`, `fallback` when left out. */
function ordersArg(args: string[], context: FunctionContext, at: number, count: number, fallback: number[]): Read<number[]> {
  if (isLeftOut(args, at)) return fallback;
  const values = allRead(numberCellsArg(args, context, at).flat());
  return isSpreadsheetErrorValue(values) ? values : ordersOf(values, count);
}

/** The horizon (horizonOf); 1 when left out. */
export function horizonArg(args: string[], context: FunctionContext, at: number): Read<number> {
  const value = optionalNumberArg(args, context, at, DEFAULT_HORIZON);
  return isSpreadsheetErrorValue(value) ? value : horizonOf(value);
}

/** A table of numbers, one row per point; `rows` of them, or #VALUE!. */
function regressorsArg(args: string[], context: FunctionContext, at: number, rows: number): Read<Matrix> {
  const grid = tableArg(args, context, at);
  const error = grid.flat().find(isSpreadsheetErrorValue);
  if (error && isSpreadsheetErrorValue(error)) return error;
  if (grid.length !== rows || !grid.flat().every(holdsNumber)) return VALUE_ERROR;
  return grid.map((row) => row.map(toNumber));
}

/** The trend at `at` (statsmodels' default for the orders when left out); one the differencing removes is #NUM!. */
function trendArg(args: string[], context: FunctionContext, at: number, order: number[], seasonal: number[]): Read<Trend> {
  const trend = wordArg(args, context, at, TRENDS, defaultTrend(order, seasonal));
  if (isSpreadsheetErrorValue(trend)) return trend;
  return trendAllowed(trend, order, seasonal) ? trend : NUM_ERROR;
}

/** What ARIMA and ARIMA.FILTER both read: the series, the orders and the trend. */
interface ModelArgs {
  points: Points;
  order: number[];
  seasonal: number[];
}

function modelArgs(args: string[], context: FunctionContext, seasonalAt: number): Read<ModelArgs> {
  const points = pointsArg(args, context);
  if (isSpreadsheetErrorValue(points)) return points;
  const order = ordersArg(args, context, 1, ORDER_LENGTH, []);
  if (isSpreadsheetErrorValue(order)) return order;
  const seasonal = ordersArg(args, context, seasonalAt, SEASONAL_LENGTH, NO_SEASON);
  return isSpreadsheetErrorValue(seasonal) ? seasonal : { points, order, seasonal };
}

/** A table that fits the sheet, or #NUM!. */
export const fitted = (table: CellValue[][]): FormulaValue => (fitsInSheet(table.length, table[0]?.length ?? 0) ? table : NUM_ERROR);

const emptyRows = (count: number): Matrix => Array.from({ length: count }, (): number[] => []);

/** The exogenous columns and their future rows (none when exog is left out); future rows without exog are #VALUE!. */
function exogArgs(args: string[], context: FunctionContext, points: number, horizon: number): Read<{ exog: Matrix | null; future: Matrix }> {
  if (isLeftOut(args, 4)) return isLeftOut(args, 5) ? { exog: null, future: emptyRows(horizon) } : VALUE_ERROR;
  const exog = regressorsArg(args, context, 4, points);
  if (isSpreadsheetErrorValue(exog) || isLeftOut(args, 5)) return isSpreadsheetErrorValue(exog) ? exog : { exog, future: [] };
  const future = regressorsArg(args, context, 5, horizon);
  if (isSpreadsheetErrorValue(future)) return future;
  return future.every((row) => row.length === (exog[0]?.length ?? 0)) ? { exog, future } : VALUE_ERROR;
}

/** The model and its data, checked against the bounds. */
interface Prepared {
  spec: ArimaSpec;
  data: ArimaData;
  future: Matrix;
  names: string[];
}

/** `exog` null: the model has no exogenous columns. */
function prepared(model: ModelArgs, trend: Trend, exog: Matrix | null, future: Matrix): Read<Prepared> {
  // Every refusal below is #NUM! too, so a series past the bound is answered before each point's regressors are built.
  if (model.points.count > MAX_POINTS) return NUM_ERROR;
  const regressors = withTrend(trend, 0, exog ?? emptyRows(model.points.count));
  const spec = arimaSpecOf(model.order, model.seasonal, regressors[0]?.length ?? 0);
  if (isSpreadsheetErrorValue(spec)) return spec;
  const short = enoughPoints(model.points.values, leastPoints(spec));
  if (short) return short;
  const futureRows = future.length > 0 ? withTrend(trend, model.points.values.length, future) : [];
  return { spec, data: { observations: model.points.values, regressors }, future: futureRows, names: arimaNames(spec, trendNames(trend)) };
}

/** The part asked for, from a fitted model. */
function arimaAnswer(model: Prepared, part: Part, isRow: boolean): FormulaValue {
  if (part === "forecast" && model.future.length === 0) return VALUE_ERROR;
  const fit = fitArima(model.spec, model.data);
  if (isSpreadsheetErrorValue(fit)) return fit;
  if (part === "residuals") return alongSeries({ values: [], isRow }, residualCells(fit.filtered.errors));
  if (part === "forecast") {
    const forecasts = arimaForecasts(model.spec, model.data, fit.params, model.future);
    return forecasts ? fitted(forecastTable(forecasts)) : NUM_ERROR;
  }
  return fitted(summaryTable(summaryOf(model, fit)));
}

const summaryOf = (model: Prepared, fit: ArimaFit): FitSummary => ({
  names: model.names,
  params: fit.params,
  covariance: fit.covariance,
  logLikelihood: fit.filtered.logLikelihood,
  points: model.data.observations.length,
  burn: differencingStates(model.spec),
});

// ARIMA(values, order, [seasonal_order], [horizon], [exog], [future_exog], [trend], [part])
const arimaHandler: FunctionHandler = (args, context) => {
  const model = modelArgs(args, context, 2);
  if (isSpreadsheetErrorValue(model)) return model;
  const horizon = horizonArg(args, context, 3);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const trend = trendArg(args, context, 6, model.order, model.seasonal);
  if (isSpreadsheetErrorValue(trend)) return trend;
  const part = wordArg(args, context, 7, PARTS, "summary");
  if (isSpreadsheetErrorValue(part)) return part;
  const exog = exogArgs(args, context, model.points.count, horizon);
  if (isSpreadsheetErrorValue(exog)) return exog;
  const ready = prepared(model, trend, exog.exog, exog.future);
  return isSpreadsheetErrorValue(ready) ? ready : arimaAnswer(ready, part, model.points.isRow);
};

/** The forecasts at given parameters; a list of the wrong length #VALUE!, a negative sigma2 or a non-stationary AR part #NUM!. */
function filterAnswer(model: Prepared, params: readonly number[]): FormulaValue {
  if (params.length !== parameterCount(model.spec)) return VALUE_ERROR;
  if (!((params[params.length - 1] ?? -1) >= 0)) return NUM_ERROR;
  const forecasts = arimaForecasts(model.spec, model.data, params, model.future);
  return forecasts && forecasts.every(({ mean, variance }) => Number.isFinite(mean) && variance >= 0) ? fitted(forecastTable(forecasts)) : NUM_ERROR;
}

// ARIMA.FILTER(values, order, params, [seasonal_order], [horizon], [trend])
const arimaFilterHandler: FunctionHandler = (args, context) => {
  const model = modelArgs(args, context, 3);
  if (isSpreadsheetErrorValue(model)) return model;
  const params = allRead(numberCellsArg(args, context, 2).flat());
  if (isSpreadsheetErrorValue(params)) return params;
  const horizon = horizonArg(args, context, 4);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const trend = trendArg(args, context, 5, model.order, model.seasonal);
  if (isSpreadsheetErrorValue(trend)) return trend;
  const ready = prepared(model, trend, null, emptyRows(horizon));
  return isSpreadsheetErrorValue(ready) ? ready : filterAnswer(ready, params);
};

functionRegistry.register({
  name: "ARIMA",
  handler: arimaHandler,
  minArgs: 2,
  maxArgs: 8,
  category: "Statistical",
  spills: true,
  description:
    'Fits ARIMA(p,d,q)(P,D,Q,s) with optional regressors by exact maximum likelihood, as statsmodels\' ARIMA(...).fit(): part "summary" (the default) spills each parameter with its standard error, z, p and 95% interval, then the log-likelihood, AIC, BIC and HQIC; "forecast" spills the next horizon points\' mean, standard error and 95% bounds; "residuals" spills the one-step forecast errors. Blank or #N/A points are missing (not an Excel function)',
  examples: ["ARIMA(B2:B100, {1,1,1})", 'ARIMA(B2:B145, {0,1,1}, {0,1,1,12}, 12, , , , "forecast")'],
});

functionRegistry.register({
  name: "ARIMA.FILTER",
  handler: arimaFilterHandler,
  minArgs: 3,
  maxArgs: 6,
  category: "Statistical",
  spills: true,
  description:
    "Runs the Kalman filter of ARIMA(p,d,q)(P,D,Q,s) at given parameters (in ARIMA's summary order) and spills the next horizon points' mean, standard error and 95% bounds, as statsmodels' ARIMA(...).filter(params).get_forecast (not an Excel function)",
  examples: ["ARIMA.FILTER(B2:B100, {1,0,0}, {5, 0.6, 1.2}, , 6)"],
});
