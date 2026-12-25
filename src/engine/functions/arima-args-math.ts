/**
 * The argument rules of ARIMA, ARIMA.FILTER and STATESPACE.LEVEL: a series whose blank and #N/A points are
 * missing (statsmodels' NaN), the orders as whole numbers, statsmodels' trend terms (a constant 1 and a time
 * index counted from 1, appended after the series as forecasts need), and the bounds that keep a fit's state
 * and its run small.
 */

import { holdsNumber } from "../numericCoercion";
import { toNumber } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { armaStates, differencingStates, type ArimaSpec } from "./arima-model-math";
import type { Matrix } from "./matrix-math";
import type { SparseCells } from "../sparseCells";
import { isMissing } from "./series-fill-math";
import type { Read } from "./table-args";

// The most states a model may carry, which bounds each filter step's work.
const MAX_STATES = 64;
// The most points a fit runs over: each likelihood evaluation is one filter pass.
export const MAX_POINTS = 10_000;
// The most forecast steps, so a huge horizon is refused before its rows are built.
const MAX_HORIZON = 10_000;

export type Trend = "n" | "c" | "t" | "ct";
export const TRENDS: readonly Trend[] = ["n", "c", "t", "ct"];

/** A horizon as a whole number of steps, truncated: 1 to MAX_HORIZON, otherwise #NUM!. */
export function horizonOf(value: number): Read<number> {
  const steps = Math.trunc(value);
  return steps >= 1 && steps <= MAX_HORIZON ? steps : NUM_ERROR;
}

/** A series' points, missing ones (blank or #N/A) null; text that is not a number #VALUE!, another error itself. */
export function seriesPoints(cells: readonly CellValue[]): Read<(number | null)[]> {
  const error = cells.find((cell) => isSpreadsheetErrorValue(cell) && !isMissing(cell));
  if (error !== undefined && isSpreadsheetErrorValue(error)) return error;
  if (!cells.every((cell) => isMissing(cell) || holdsNumber(cell))) return VALUE_ERROR;
  return cells.map((cell) => (isMissing(cell) ? null : toNumber(cell)));
}

/** seriesPoints of a line read as its stored cells: the same points, each place not kept a blank, so missing. */
export function storedSeriesPoints(cells: SparseCells): Read<(number | null)[]> {
  const kept = seriesPoints(cells.values);
  if (isSpreadsheetErrorValue(kept)) return kept;
  const points: (number | null)[] = new Array<number | null>(cells.size).fill(null);
  cells.places.forEach((place, index) => {
    points[place] = kept[index] ?? null;
  });
  return points;
}

/** `count` whole non-negative orders; a different count #VALUE!, a fraction or negative #NUM!. */
export function ordersOf(values: readonly number[], count: number): Read<number[]> {
  if (values.length !== count) return VALUE_ERROR;
  return values.every((value) => Number.isInteger(value) && value >= 0) ? [...values] : NUM_ERROR;
}

/** The model's orders; a seasonal term needs a period of at least 2, and the state must stay within MAX_STATES. */
export function arimaSpecOf(order: readonly number[], seasonal: readonly number[], regressors: number): Read<ArimaSpec> {
  const [p = 0, d = 0, q = 0] = order;
  const [seasonalP = 0, seasonalD = 0, seasonalQ = 0, period = 0] = seasonal;
  const seasonalTerms = seasonalP + seasonalD + seasonalQ > 0;
  if (seasonalTerms && period < 2) return NUM_ERROR;
  const spec = { p, d, q, seasonalP, seasonalD, seasonalQ, period: seasonalTerms ? period : 0, regressors };
  return differencingStates(spec) + armaStates(spec) <= MAX_STATES ? spec : NUM_ERROR;
}

/** statsmodels' default: a constant without integration, none with it. */
export const defaultTrend = (order: readonly number[], seasonal: readonly number[]): Trend => ((order[1] ?? 0) + (seasonal[1] ?? 0) > 0 ? "n" : "c");

/** The trend's columns' names. */
export const trendNames = (trend: Trend): string[] => [...(trend.includes("c") ? ["const"] : []), ...(trend.includes("t") ? ["trend"] : [])];

/** A trend term of lower order than d + D would be differenced away, which statsmodels refuses. */
export function trendAllowed(trend: Trend, order: readonly number[], seasonal: readonly number[]): boolean {
  const lowest = trend.includes("c") ? 0 : trend.includes("t") ? 1 : Number.POSITIVE_INFINITY;
  return lowest >= (order[1] ?? 0) + (seasonal[1] ?? 0);
}

/** The trend's columns for points `first` … `first + count − 1` (counted from 0), the time index from 1. */
const trendRows = (trend: Trend, first: number, count: number): Matrix =>
  Array.from({ length: count }, (_, i) => [...(trend.includes("c") ? [1] : []), ...(trend.includes("t") ? [first + i + 1] : [])]);

/** Each point's regressors: the trend's columns, then the exogenous ones. */
export const withTrend = (trend: Trend, first: number, exog: Matrix): Matrix => trendRows(trend, first, exog.length).map((row, i) => row.concat(exog[i] ?? []));

/** The known points a model needs: d + D·s + p + q + P·s + Q·s + 1, and one per regressor. */
export const leastPoints = (spec: ArimaSpec): number =>
  spec.d + spec.seasonalD * spec.period + spec.p + spec.q + (spec.seasonalP + spec.seasonalQ) * spec.period + 1 + spec.regressors;

/** A series long enough for the model and within MAX_POINTS. */
export function enoughPoints(points: readonly (number | null)[], least: number): SpreadsheetError | null {
  const known = points.filter((point) => point !== null).length;
  return known >= least && points.length <= MAX_POINTS ? null : NUM_ERROR;
}
