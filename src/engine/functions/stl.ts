/**
 * STL and MSTL: not Excel or Google Sheets functions; statsmodels' `tsa.seasonal.STL` and `MSTL`. The series is read
 * as DECOMPOSE reads it (text that is a number counts; a blank or other text point is #VALUE!). Each spills a header
 * and a row per point; a series in a row spills transposed. The rules live in stl-math.ts and mstl-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { enoughPoints } from "./arima-args-math";
import { mstlDecompose, mstlTable } from "./mstl-math";
import { stlOf, stlTable } from "./stl-math";
import { allRead, booleanArg, isLeftOut, numberArg, numberCellsArg, type Read } from "./table-args";
import { seriesArg, type Series } from "./time-series";

/** A number that may be left out: undefined then. */
const optionalArg = (args: string[], context: FunctionContext, at: number): Read<number | undefined> =>
  isLeftOut(args, at) ? undefined : numberArg(args, context, at);

/** Every cell of a range, array or single value as a number, left out as undefined. */
const numberListArg = (args: string[], context: FunctionContext, at: number): Read<number[] | undefined> =>
  isLeftOut(args, at) ? undefined : allRead(numberCellsArg(args, context, at).flat());

/** MSTL's lmbda: a number, "auto" in any case, or left out; other text or a logical is #VALUE!. */
function lambdaArg(args: string[], context: FunctionContext, at: number): Read<number | "auto" | undefined> {
  if (isLeftOut(args, at)) return undefined;
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (isSpreadsheetErrorValue(value) || typeof value === "number") return value;
  return typeof value === "string" && value.toLowerCase() === "auto" ? "auto" : VALUE_ERROR;
}

/** The table along the series: as it is for a column, transposed for a row. */
const alongSeries = (series: Series, table: (string | number)[][]): FormulaValue =>
  series.isRow ? (table[0] ?? []).map((_, column) => table.map((row) => row[column] ?? 0)) : table;

/** STL's optional numbers, from index 3 on: seasonal, trend, low_pass, inner_iter, outer_iter. */
function stlNumbers(args: string[], context: FunctionContext): Read<(number | undefined)[]> {
  const read = [3, 4, 5, 6, 7].map((at) => optionalArg(args, context, at));
  const failed = read.find(isSpreadsheetErrorValue);
  return failed ?? read.filter((value): value is number | undefined => !isSpreadsheetErrorValue(value));
}

// STL(values, period, [robust], [seasonal], [trend], [low_pass], [inner_iter], [outer_iter])
const stlHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const period = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(period)) return period;
  const robust = booleanArg(args, context, 2);
  if (isSpreadsheetErrorValue(robust)) return robust;
  const numbers = stlNumbers(args, context);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const [seasonal, trend, lowPass, innerIter, outerIter] = numbers;
  const tooLong = enoughPoints(series.values, 0);
  if (tooLong) return tooLong;
  const parts = stlOf(series.values, { period, seasonal, trend, lowPass, robust, innerIter, outerIter });
  return isSpreadsheetErrorValue(parts) ? parts : alongSeries(series, stlTable(parts));
};

// MSTL(values, periods, [windows], [iterate], [lmbda], [robust])
const mstlHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const periods = allRead(numberCellsArg(args, context, 1).flat());
  if (isSpreadsheetErrorValue(periods)) return periods;
  const windows = numberListArg(args, context, 2);
  if (isSpreadsheetErrorValue(windows)) return windows;
  const iterate = optionalArg(args, context, 3);
  if (isSpreadsheetErrorValue(iterate)) return iterate;
  const lambda = lambdaArg(args, context, 4);
  if (isSpreadsheetErrorValue(lambda)) return lambda;
  const robust = booleanArg(args, context, 5);
  if (isSpreadsheetErrorValue(robust)) return robust;
  const tooLong = enoughPoints(series.values, 0);
  if (tooLong) return tooLong;
  const parts = mstlDecompose(series.values, { periods, windows, iterate, lambda, robust });
  return isSpreadsheetErrorValue(parts) ? parts : alongSeries(series, mstlTable(parts));
};

functionRegistry.register({
  name: "STL",
  handler: stlHandler,
  minArgs: 2,
  maxArgs: 8,
  category: "Statistical",
  spills: true,
  description:
    "Splits a series into trend, seasonal and residual parts by LOESS, as statsmodels' STL: period is the season's length, robust TRUE reweights outliers; seasonal (7), trend, low_pass and the inner/outer iterations default as statsmodels; spills a header and trend, seasonal, resid and weights per point (not an Excel function)",
  examples: ["STL(B2:B730, 7, TRUE)", "STL(B2:B145, 12, , 13)"],
});

functionRegistry.register({
  name: "MSTL",
  handler: mstlHandler,
  minArgs: 2,
  maxArgs: 6,
  category: "Statistical",
  spills: true,
  description:
    'Splits a series with several seasonal periods into trend, one seasonal part per period and a residual, as statsmodels\' MSTL: periods is a list ({24, 168}); windows, iterate (2), lmbda (a Box-Cox lambda or "auto") and robust are optional; spills a header and trend, seasonal_<period>…, resid and weights per point (not an Excel function)',
  examples: ["MSTL(B2:B5000, {24, 168})", 'MSTL(B2:B200, {7, 30}, , , "auto")'],
});
