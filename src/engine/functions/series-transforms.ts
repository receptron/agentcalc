/**
 * DIFF, PCTCHANGE, ROLLING and EXPANDING: not Excel functions; they compute what pandas' `diff`,
 * `pct_change`, `rolling` and `expanding` do, over a series read as the time series functions read
 * theirs. Each answers a value per point, along the series. The rules live in series-transforms-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { aggregatorFor } from "./let-lambda";
import { calculatingOnce } from "../calculatedOnce";
import { durationRollingHandler, isDurationWindow, ROLLING_BY_ARG, type Aggregate } from "./rolling-time";
import { difference, expandingWindows, finiteCell, percentChange, rollingWindows, type WindowSpan } from "./series-transforms-math";
import { answersByGroup, groupsArg, pointsAt } from "./series-groups";
import { bySeriesGroups } from "./series-groups-math";
import { isLeftOut, numberArg, optionalNumberArg } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";

const ONE_PERIOD = 1;
/** A count window takes no dates and no closed side, so it refuses a fifth argument as it always has. */
const COUNT_WINDOW_MAX_ARGS = 4;
const [DATES_ARG, CLOSED_ARG] = [4, 5];
const EXPANDING_MIN_PERIODS = 1;
const EXPANDING_BY_ARG = 3;

/** Whether a count-window ROLLING is given dates or closed: any argument past min_periods, unless the only
 *  one given there is by. */
const givesTimeArgs = (args: string[]): boolean =>
  args.length > COUNT_WINDOW_MAX_ARGS && !(isLeftOut(args, DATES_ARG) && isLeftOut(args, CLOSED_ARG) && !isLeftOut(args, ROLLING_BY_ARG));

/** A handler for a point-by-point change at a distance: `change(values, periods)` along the series. */
const changeHandler =
  (change: (values: readonly number[], periods: number) => CellValue[] | SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const series = seriesArg(args, context, 0);
    if (isSpreadsheetErrorValue(series)) return series;
    const periods = optionalNumberArg(args, context, 1, ONE_PERIOD);
    if (typeof periods !== "number") return periods;
    const groups = groupsArg(args, context, 2, series.values.length, series.isRow);
    if (isSpreadsheetErrorValue(groups)) return groups;
    const changes = bySeriesGroups(series.values, groups, (values) => change(values, periods));
    return isSpreadsheetErrorValue(changes) ? changes : alongSeries(series, changes);
  };

/** A window's points as a column, as a function of a table is given them. */
export const windowColumn = (values: readonly number[], span: WindowSpan): CellValue[][] => values.slice(span.start, span.end).map((value) => [value]);

/** Each point's answer over its window, along the series; #N/A for a point with no window. */
export function alongWindows(series: Series, windows: (WindowSpan | null)[] | SpreadsheetError, answer: (span: WindowSpan) => CellValue): FormulaValue {
  if (isSpreadsheetErrorValue(windows)) return windows;
  return alongSeries(
    series,
    windows.map((span) => (span ? finiteCell(answer(span)) : NA_ERROR)),
  );
}

/** Each point's answer over its window among `values`; #N/A for a point with no window. */
function windowAnswers(values: readonly number[], windows: (WindowSpan | null)[] | SpreadsheetError, aggregate: Aggregate): CellValue[] | SpreadsheetError {
  if (isSpreadsheetErrorValue(windows)) return windows;
  return windows.map((span) => (span ? finiteCell(aggregate(windowColumn(values, span))) : NA_ERROR));
}

/** The answers of `windowsOf` (each point's window among a group's `count` points) along the series, with by
 *  at `byArg` within each group. */
function groupedWindowAnswers(
  args: string[],
  context: FunctionContext,
  byArg: number,
  series: Series,
  aggregate: Aggregate,
  windowsOf: (count: number) => (WindowSpan | null)[] | SpreadsheetError,
): FormulaValue {
  const shape = { count: series.values.length, isRow: series.isRow };
  const answers = answersByGroup(args, context, byArg, shape, (positions) =>
    windowAnswers(pointsAt(series.values, positions), windowsOf(positions.length), aggregate),
  );
  return isSpreadsheetErrorValue(answers) ? answers : alongSeries(series, answers);
}

// ROLLING(values, window, function, [min_periods], [dates], [closed], [by]): the function (a name such as SUM,
// or a LAMBDA of one parameter) over each point's window, given as a column. A window such as "7D" is a
// duration over the dates (rolling-time.ts).
const rollingHandler: FunctionHandler = (args, context) => {
  const windowRead = calculatingOnce(context, args[1]);
  if (isDurationWindow(args, windowRead)) return durationRollingHandler(args, context, windowRead);
  if (givesTimeArgs(args)) throw new Error(`ROLLING takes dates and closed only with a duration window such as "7D"`);
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const window = numberArg(args, windowRead, 1);
  if (typeof window !== "number") return window;
  const aggregate = aggregatorFor(requiredArg(context, args, 2), context);
  const minPeriods = optionalNumberArg(args, context, 3, window);
  if (isSpreadsheetErrorValue(aggregate) || typeof minPeriods !== "number") return isSpreadsheetErrorValue(aggregate) ? aggregate : minPeriods;
  return groupedWindowAnswers(args, context, ROLLING_BY_ARG, series, aggregate, (count) => rollingWindows(count, window, minPeriods));
};

// EXPANDING(values, function, [min_periods], [by]): the function over every point up to each one, as ROLLING's.
const expandingHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const aggregate = aggregatorFor(requiredArg(context, args, 1), context);
  if (isSpreadsheetErrorValue(aggregate)) return aggregate;
  const minPeriods = optionalNumberArg(args, context, 2, EXPANDING_MIN_PERIODS);
  if (typeof minPeriods !== "number") return minPeriods;
  return groupedWindowAnswers(args, context, EXPANDING_BY_ARG, series, aggregate, (count) => expandingWindows(count, minPeriods));
};

const SERIES_TRANSFORMS = [
  {
    name: "DIFF",
    handler: changeHandler(difference),
    minArgs: 1,
    maxArgs: 3,
    description:
      "Each point of a series less the one periods (default 1) before it, as pandas' diff; with by (group keys, one per point), the one before it in its group; #N/A where there is none; spills (not an Excel function)",
    examples: ["DIFF(B2:B100)", "DIFF(B2:B100, 12)", "DIFF(C2:C100, 1, A2:A100)"],
  },
  {
    name: "PCTCHANGE",
    handler: changeHandler(percentChange),
    minArgs: 1,
    maxArgs: 3,
    description:
      "Each point's change from the one periods (default 1) before it, as a fraction, as pandas' pct_change; with by (group keys, one per point), from the one before it in its group; spills (not an Excel function)",
    examples: ["PCTCHANGE(B2:B100)", "PCTCHANGE(B2:B100, 12)", "PCTCHANGE(C2:C100, 1, A2:A100)"],
  },
  {
    name: "ROLLING",
    handler: rollingHandler,
    minArgs: 3,
    maxArgs: 7,
    description:
      'A function (SUM, AVERAGE, MEDIAN, STDEV… or a LAMBDA of one parameter) over each point\'s window of the last window points, as pandas\' rolling; #N/A where fewer than min_periods (default the window) exist. A duration window ("7D", "12h", "30min") with dates (rising or falling) covers the points within it, as pandas\' rolling("7D", on=dates); closed "right" (default), "left", "both" or "neither"; min_periods then defaults to 1; with by (group keys, one per point), within its group (its own windows, min_periods counted in it); spills (not an Excel function)',
    examples: [
      "ROLLING(B2:B100, 7, AVERAGE)",
      "ROLLING(B2:B100, 3, LAMBDA(w, MAX(w) - MIN(w)), 1)",
      'ROLLING(B2:B100, "7D", AVERAGE, , A2:A100)',
      "ROLLING(C2:C5000, 7, AVERAGE, , , , A2:A5000)",
    ],
  },
  {
    name: "EXPANDING",
    handler: expandingHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      "A function (SUM, AVERAGE, MAX, STDEV… or a LAMBDA of one parameter) over every point up to each one, as pandas' expanding; #N/A where fewer than min_periods (default 1) exist; with by (group keys, one per point), within its group; spills (not an Excel function)",
    examples: ["EXPANDING(B2:B100, AVERAGE)", "EXPANDING(B2:B100, STDEV, 3)", "EXPANDING(C2:C100, MAX, , A2:A100)"],
  },
];

SERIES_TRANSFORMS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
