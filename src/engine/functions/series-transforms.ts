/**
 * DIFF, PCTCHANGE, ROLLING and EXPANDING: not Excel functions; they compute what pandas' `diff`,
 * `pct_change`, `rolling` and `expanding` do, over a series read as the time series functions read
 * theirs. Each answers a value per point, along the series. The rules live in series-transforms-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { aggregatorFor } from "./let-lambda";
import { durationRollingHandler, isDurationWindow } from "./rolling-time";
import { difference, expandingWindows, finiteCell, percentChange, rollingWindows, type WindowSpan } from "./series-transforms-math";
import { groupsArg } from "./series-groups";
import { bySeriesGroups } from "./series-groups-math";
import { numberArg, optionalNumberArg } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";

const ONE_PERIOD = 1;
/** A count window takes no dates and no closed side, so it refuses a fifth argument as it always has. */
const COUNT_WINDOW_MAX_ARGS = 4;
const EXPANDING_MIN_PERIODS = 1;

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

// ROLLING(values, window, function, [min_periods], [dates], [closed]): the function (a name such as SUM, or
// a LAMBDA of one parameter) over each point's window, given as a column. A window such as "7D" is a
// duration over the dates (rolling-time.ts).
const rollingHandler: FunctionHandler = (args, context) => {
  if (isDurationWindow(args, context)) return durationRollingHandler(args, context);
  if (args.length > COUNT_WINDOW_MAX_ARGS) throw new Error(`ROLLING takes dates and closed only with a duration window such as "7D"`);
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const window = numberArg(args, context, 1);
  if (typeof window !== "number") return window;
  const aggregate = aggregatorFor(requiredArg(context, args, 2), context);
  const minPeriods = optionalNumberArg(args, context, 3, window);
  if (isSpreadsheetErrorValue(aggregate) || typeof minPeriods !== "number") return isSpreadsheetErrorValue(aggregate) ? aggregate : minPeriods;
  return alongWindows(series, rollingWindows(series.values.length, window, minPeriods), (span) => aggregate(windowColumn(series.values, span)));
};

// EXPANDING(values, function, [min_periods]): the function over every point up to each one, as ROLLING's.
const expandingHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const aggregate = aggregatorFor(requiredArg(context, args, 1), context);
  if (isSpreadsheetErrorValue(aggregate)) return aggregate;
  const minPeriods = optionalNumberArg(args, context, 2, EXPANDING_MIN_PERIODS);
  if (typeof minPeriods !== "number") return minPeriods;
  return alongWindows(series, expandingWindows(series.values.length, minPeriods), (span) => aggregate(windowColumn(series.values, span)));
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
    maxArgs: 6,
    description:
      'A function (SUM, AVERAGE, MEDIAN, STDEV… or a LAMBDA of one parameter) over each point\'s window of the last window points, as pandas\' rolling; #N/A where fewer than min_periods (default the window) exist. A duration window ("7D", "12h", "30min") with dates (rising or falling) covers the points within it, as pandas\' rolling("7D", on=dates); closed "right" (default), "left", "both" or "neither"; min_periods then defaults to 1; spills (not an Excel function)',
    examples: ["ROLLING(B2:B100, 7, AVERAGE)", "ROLLING(B2:B100, 3, LAMBDA(w, MAX(w) - MIN(w)), 1)", 'ROLLING(B2:B100, "7D", AVERAGE, , A2:A100)'],
  },
  {
    name: "EXPANDING",
    handler: expandingHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      "A function (SUM, AVERAGE, MAX, STDEV… or a LAMBDA of one parameter) over every point up to each one, as pandas' expanding; #N/A where fewer than min_periods (default 1) exist; spills (not an Excel function)",
    examples: ["EXPANDING(B2:B100, AVERAGE)", "EXPANDING(B2:B100, STDEV, 3)"],
  },
];

SERIES_TRANSFORMS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
