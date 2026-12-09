/**
 * ROLLING over a duration: `ROLLING(values, "7D", function, [min_periods], dates, [closed])`, as pandas'
 * `rolling("7D", on=dates, min_periods=…, closed=…)`. The rules live in rolling-time-math.ts.
 */

import { BLANK_ELEMENT } from "../blankElement";
import { requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { aggregatorFor } from "./let-lambda";
import { closedSide, durationMilliseconds, timeWindows, type ClosedSide } from "./rolling-time-math";
import { finiteCell, type WindowSpan } from "./series-transforms-math";
import { isLeftOut, optionalNumberArg, valueOrError } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";

const WINDOW_ARG = 1;
const MIN_PERIODS_ARG = 3;
const DATES_ARG = 4;
const CLOSED_ARG = 5;
/** pandas' min_periods for a duration window: one point. */
const DURATION_MIN_PERIODS = 1;

/** Whether ROLLING's window is a duration such as `"7D"`; any other window reads as a count, as before. */
export function isDurationWindow(args: string[], context: FunctionContext): boolean {
  if (isLeftOut(args, WINDOW_ARG)) return false;
  const window = valueOrError(args[WINDOW_ARG] ?? "", context);
  return typeof window === "string" && durationMilliseconds(window) !== null;
}

/** The dates, one per point of the series and laid out as it is. */
function datesArg(args: string[], context: FunctionContext, series: Series): Series | SpreadsheetError {
  if (isLeftOut(args, DATES_ARG)) return VALUE_ERROR;
  const dates = seriesArg(args, context, DATES_ARG);
  if (isSpreadsheetErrorValue(dates)) return dates;
  return dates.values.length === series.values.length && (dates.isRow === series.isRow || dates.values.length === 1) ? dates : VALUE_ERROR;
}

/** `closed`, `"right"` when left out. */
function closedArg(args: string[], context: FunctionContext): ClosedSide | SpreadsheetError {
  if (isLeftOut(args, CLOSED_ARG)) return "right";
  const value = valueOrError(args[CLOSED_ARG] ?? "", context);
  if (isSpreadsheetErrorValue(value)) return value;
  return closedSide(String(value)) ?? VALUE_ERROR;
}

/** Each point's windows over the duration, read from the arguments after the values. */
function durationWindows(args: string[], context: FunctionContext, series: Series): (WindowSpan | null)[] | SpreadsheetError {
  const windowMs = durationMilliseconds(String(valueOrError(args[WINDOW_ARG] ?? "", context)));
  if (windowMs === null) return VALUE_ERROR;
  const minPeriods = optionalNumberArg(args, context, MIN_PERIODS_ARG, DURATION_MIN_PERIODS);
  if (typeof minPeriods !== "number") return minPeriods;
  const dates = datesArg(args, context, series);
  if (isSpreadsheetErrorValue(dates)) return dates;
  const closed = closedArg(args, context);
  return isSpreadsheetErrorValue(closed) ? closed : timeWindows(dates.values, windowMs, closed, minPeriods);
}

/** A window's points as a column; an empty window (min_periods 0) is one blank cell, so SUM answers 0. */
const spanColumn = (values: readonly number[], span: WindowSpan): CellValue[][] =>
  span.end > span.start ? values.slice(span.start, span.end).map((value) => [value]) : [[BLANK_ELEMENT]];

/** ROLLING with a duration window: the function over each point's window, along the series. */
export const durationRollingHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const aggregate = aggregatorFor(requiredArg(context, args, 2), context);
  if (isSpreadsheetErrorValue(aggregate)) return aggregate;
  const windows = durationWindows(args, context, series);
  if (isSpreadsheetErrorValue(windows)) return windows;
  return alongSeries(
    series,
    windows.map((span) => (span ? finiteCell(aggregate(spanColumn(series.values, span))) : NA_ERROR)),
  );
};
