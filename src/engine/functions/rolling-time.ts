/**
 * ROLLING over a duration: `ROLLING(values, "7D", function, [min_periods], dates, [closed])`, as pandas'
 * `rolling("7D", on=dates, min_periods=…, closed=…)`. The rules live in rolling-time-math.ts.
 */

import { BLANK_ELEMENT } from "../blankElement";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { emptyWindowAnswer, type EmptyWindowAnswer } from "./empty-window";
import { aggregatorFor } from "./let-lambda";
import { closedSide, durationMilliseconds, timeWindows, type ClosedSide } from "./rolling-time-math";
import { finiteCell, type WindowSpan } from "./series-transforms-math";
import { answersByGroup, pointsAt } from "./series-groups";
import { isLeftOut, optionalNumberArg, valueOrError } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";

const WINDOW_ARG = 1;
const MIN_PERIODS_ARG = 3;
const DATES_ARG = 4;
const CLOSED_ARG = 5;
/** ROLLING's `by`, after closed, for a count window and a duration window alike. */
export const ROLLING_BY_ARG = 6;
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

/** A function of a window's points as a column: a name such as SUM, or a LAMBDA of one parameter. */
export type Aggregate = (column: CellValue[][]) => CellValue;

/** A duration window's settings, read from the arguments after the values. */
interface DurationWindow {
  windowMs: number;
  minPeriods: number;
  dates: readonly number[];
  closed: ClosedSide;
}

/** The duration window the arguments after the values give, or the first error among them. */
function durationWindowArg(args: string[], context: FunctionContext, series: Series): DurationWindow | SpreadsheetError {
  const windowMs = durationMilliseconds(String(valueOrError(args[WINDOW_ARG] ?? "", context)));
  if (windowMs === null) return VALUE_ERROR;
  const minPeriods = optionalNumberArg(args, context, MIN_PERIODS_ARG, DURATION_MIN_PERIODS);
  if (typeof minPeriods !== "number") return minPeriods;
  const dates = datesArg(args, context, series);
  if (isSpreadsheetErrorValue(dates)) return dates;
  const closed = closedArg(args, context);
  return isSpreadsheetErrorValue(closed) ? closed : { windowMs, minPeriods, dates: dates.values, closed };
}

/** ROLLING's function: what it answers over a window's points, and over a window with none. */
interface WindowFunction {
  aggregate: Aggregate;
  empty: EmptyWindowAnswer;
}

/** The function over a window's points as a column; an empty window (min_periods 0) answers as pandas does. */
function windowAnswer(values: readonly number[], span: WindowSpan, windowFunction: WindowFunction): CellValue {
  if (span.end > span.start) return finiteCell(windowFunction.aggregate(values.slice(span.start, span.end).map((value) => [value])));
  return windowFunction.empty === "call" ? finiteCell(windowFunction.aggregate([[BLANK_ELEMENT]])) : windowFunction.empty;
}

/** The answers at `positions` (one group's, or every point's): the function over each point's window among them. */
function durationAnswers(series: Series, window: DurationWindow, windowFunction: WindowFunction, positions: number[]): CellValue[] | SpreadsheetError {
  const values = pointsAt(series.values, positions);
  const windows = timeWindows(pointsAt(window.dates, positions), window.windowMs, window.closed, window.minPeriods);
  if (isSpreadsheetErrorValue(windows)) return windows;
  return windows.map((span) => (span ? windowAnswer(values, span, windowFunction) : NA_ERROR));
}

/** ROLLING with a duration window: the function over each point's window, along the series; with by, within its group. */
export const durationRollingHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const aggregate = aggregatorFor(requiredArg(context, args, 2), context);
  if (isSpreadsheetErrorValue(aggregate)) return aggregate;
  const window = durationWindowArg(args, context, series);
  if (isSpreadsheetErrorValue(window)) return window;
  const shape = { count: series.values.length, isRow: series.isRow };
  const windowFunction = { aggregate, empty: emptyWindowAnswer(requiredArg(context, args, 2), (name) => functionRegistry.hasFunction(name)) };
  const answers = answersByGroup(args, context, ROLLING_BY_ARG, shape, (positions) => durationAnswers(series, window, windowFunction, positions));
  return isSpreadsheetErrorValue(answers) ? answers : alongSeries(series, answers);
};
