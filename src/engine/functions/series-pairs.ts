/**
 * ROLLING2: not an Excel function; a function of two series over each point's window, as pandas'
 * `rolling(window, min_periods).corr(other)` and `.cov(other)` answer, for any function of two ranges
 * (CORREL, COVARIANCE.S, SLOPE…) or LAMBDA of two parameters. The series are read as the time series
 * functions read theirs, and must be as long as each other (#N/A otherwise, as Excel's paired functions).
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { pairAggregatorFor } from "./let-lambda";
import { alongWindows, windowColumn } from "./series-transforms";
import { rollingWindows } from "./series-transforms-math";
import { numberArg, optionalNumberArg } from "./table-args";
import { seriesArg, type Series } from "./time-series";

const MIN_PERIODS_PLACE = 4;

/** The two series, the first and second arguments, of one length. */
function seriesPairArg(args: string[], context: FunctionContext): [Series, Series] | SpreadsheetError {
  const first = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(first)) return first;
  const second = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(second)) return second;
  return first.values.length === second.values.length ? [first, second] : NA_ERROR;
}

// ROLLING2(values1, values2, window, function, [min_periods]): the function of the two windows, each as a column.
const rolling2Handler: FunctionHandler = (args, context) => {
  const pair = seriesPairArg(args, context);
  if (isSpreadsheetErrorValue(pair)) return pair;
  const window = numberArg(args, context, 2);
  if (typeof window !== "number") return window;
  const aggregate = pairAggregatorFor(requiredArg(context, args, 3), context);
  if (isSpreadsheetErrorValue(aggregate)) return aggregate;
  const minPeriods = optionalNumberArg(args, context, MIN_PERIODS_PLACE, window);
  if (typeof minPeriods !== "number") return minPeriods;
  const [first, second] = pair;
  const windows = rollingWindows(first.values.length, window, minPeriods);
  return alongWindows(first, windows, (span) => aggregate(windowColumn(first.values, span), windowColumn(second.values, span)));
};

functionRegistry.register({
  name: "ROLLING2",
  handler: rolling2Handler,
  minArgs: 4,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    "A function of two series (CORREL, COVARIANCE.S, SLOPE… or a LAMBDA of two parameters) over each point's window of the last window points of both, as pandas' rolling corr and cov; #N/A where fewer than min_periods (default the window) exist; spills (not an Excel function)",
  examples: ["ROLLING2(B2:B100, C2:C100, 20, CORREL)", "ROLLING2(B2:B100, C2:C100, 20, SLOPE, 5)"],
});
