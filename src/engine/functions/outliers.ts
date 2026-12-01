/**
 * ZSCORE and OUTLIERS: not Excel functions; they compute what pandas does, over a series read as the
 * time series functions read theirs, a value per point along it. The rules live in outliers-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { IQR_FENCE, ZSCORE_LIMIT, outlierFlags, zScores, type OutlierMethod } from "./outliers-math";
import { optionalNumberArg } from "./table-args";
import { alongSeries, seriesArg } from "./time-series";

const METHOD_AT = 1;
const THRESHOLD_AT = 2;

// ZSCORE(values)
const zscoreHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  return isSpreadsheetErrorValue(series) ? series : alongSeries(series, zScores(series.values));
};

/** OUTLIERS' method: "iqr" (the default) or "zscore", in any case; anything else #VALUE!. */
function methodArg(args: string[], context: FunctionContext): OutlierMethod | SpreadsheetError {
  const arg = args[METHOD_AT]?.trim() ?? "";
  if (arg === "") return "iqr";
  const value = context.evaluateFormula(arg);
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return name === "iqr" || name === "zscore" ? name : VALUE_ERROR;
}

// OUTLIERS(values, [method], [threshold])
const outliersHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const method = methodArg(args, context);
  if (isSpreadsheetErrorValue(method)) return method;
  const threshold = optionalNumberArg(args, context, THRESHOLD_AT, method === "iqr" ? IQR_FENCE : ZSCORE_LIMIT);
  if (typeof threshold !== "number") return threshold;
  const flags = outlierFlags(series.values, method, threshold);
  return isSpreadsheetErrorValue(flags) ? flags : alongSeries(series, flags);
};

[
  {
    name: "ZSCORE",
    handler: zscoreHandler,
    minArgs: 1,
    maxArgs: 1,
    description: "Each value's distance from the mean in sample standard deviations, as pandas' (s - s.mean()) / s.std(); spills (not an Excel function)",
    examples: ["ZSCORE(B2:B100)"],
  },
  {
    name: "OUTLIERS",
    handler: outliersHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'TRUE for each value outside the fences: threshold (default 1.5) interquartile ranges beyond the quartiles ("iqr", the default), or threshold (default 3) standard deviations from the mean ("zscore"); spills (not an Excel function)',
    examples: ["OUTLIERS(B2:B100)", 'OUTLIERS(B2:B100, "zscore", 2.5)'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
