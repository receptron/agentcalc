/**
 * CHANGEPOINTS: not an Excel or Google Sheets function; ruptures' Pelt, Binseg and Dynp under the L2 cost. The series is
 * read as DECOMPOSE reads it (a blank or text point is #VALUE!), and the positions where a new segment starts spill
 * along it. The rules live in changepoint-args-math.ts, changepoint-math.ts and changepoint-cost-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { enoughPoints } from "./arima-args-math";
import { changepointStarts, DEFAULT_MIN_SIZE, methodNamed, type ChangepointSearch } from "./changepoint-args-math";
import type { ChangepointMethod } from "./changepoint-math";
import { isLeftOut, numberArg, type Read } from "./table-args";
import { alongSeries, seriesArg } from "./time-series";

/** The method: "pelt" (the default), "binseg" or "dynp", in any case; anything else #VALUE!. */
function methodArg(args: string[], context: FunctionContext): Read<ChangepointMethod> {
  if (isLeftOut(args, 1)) return "pelt";
  const value = context.evaluateFormula(requiredArg(context, args, 1));
  if (isSpreadsheetErrorValue(value)) return value;
  return (typeof value === "string" ? methodNamed(value) : null) ?? VALUE_ERROR;
}

/** The method, its penalty or count, and min_size (2 when left out), as read; their ranges are checked later. */
function searchArg(args: string[], context: FunctionContext): Read<ChangepointSearch> {
  const method = methodArg(args, context);
  const amount = numberArg(args, context, 2);
  const minSize = isLeftOut(args, 3) ? DEFAULT_MIN_SIZE : numberArg(args, context, 3);
  if (isSpreadsheetErrorValue(method)) return method;
  if (isSpreadsheetErrorValue(amount)) return amount;
  return isSpreadsheetErrorValue(minSize) ? minSize : { method, amount, minSize };
}

// CHANGEPOINTS(values, [method], penalty_or_count, [min_size])
const changepointsHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const search = searchArg(args, context);
  if (isSpreadsheetErrorValue(search)) return search;
  const starts = enoughPoints(series.values, 0) ?? changepointStarts(series.values, search);
  if (isSpreadsheetErrorValue(starts)) return starts;
  return starts.length === 0 ? NA_ERROR : alongSeries(series, starts);
};

functionRegistry.register({
  name: "CHANGEPOINTS",
  handler: changepointsHandler,
  minArgs: 3,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    'Finds where a series\' level shifts, as ruptures\' change-point searches under the L2 cost: method "pelt" (the default; penalty_or_count is the penalty per change), "binseg" or "dynp" (penalty_or_count is the number of changes); min_size is the shortest segment (2); spills the positions where each new segment starts, counted from 1, or #N/A when there is none (not an Excel function)',
  examples: ['CHANGEPOINTS(B2:B500, "pelt", 10)', 'CHANGEPOINTS(B2:B200, "dynp", 3, 5)'],
});
