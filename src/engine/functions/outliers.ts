/**
 * ZSCORE and OUTLIERS: not Excel functions; they compute what pandas does (OUTLIERS' "mad" the modified z-score,
 * "hampel" R pracma's filter), over a series read as the time series functions read theirs, a value per point along
 * it. The rules live in outliers-math.ts and robust-outliers-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { IQR_FENCE, ZSCORE_LIMIT, outlierFlags, zScores, type OutlierMethod } from "./outliers-math";
import { answersByGroup, pointsAt } from "./series-groups";
import { isLeftOut, optionalNumberArg } from "./table-args";
import { HAMPEL_HALF_WINDOW, HAMPEL_LIMIT, hampelFlags, MODIFIED_Z_LIMIT, modifiedZFlags } from "./robust-outliers-math";
import type { CellValue } from "../types";
import { alongSeries, seriesArg } from "./time-series";

const METHOD_AT = 1;
const ZSCORE_BY_AT = 1;
const THRESHOLD_AT = 2;
const HALF_WINDOW_AT = 3;

// ZSCORE(values, [by])
const zscoreHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const shape = { count: series.values.length, isRow: series.isRow };
  const scores = answersByGroup(args, context, ZSCORE_BY_AT, shape, (positions) => zScores(pointsAt(series.values, positions)));
  return isSpreadsheetErrorValue(scores) ? scores : alongSeries(series, scores);
};

type Method = OutlierMethod | "mad" | "hampel";
const METHODS: readonly Method[] = ["iqr", "zscore", "mad", "hampel"];
const DEFAULT_THRESHOLDS: Readonly<Record<Method, number>> = { iqr: IQR_FENCE, zscore: ZSCORE_LIMIT, mad: MODIFIED_Z_LIMIT, hampel: HAMPEL_LIMIT };

/** OUTLIERS' method: "iqr" (the default), "zscore", "mad" or "hampel", in any case; anything else #VALUE!. */
function methodArg(args: string[], context: FunctionContext): Method | SpreadsheetError {
  const arg = args[METHOD_AT]?.trim() ?? "";
  if (arg === "") return "iqr";
  const value = context.evaluateFormula(arg);
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return METHODS.find((method) => method === name) ?? VALUE_ERROR;
}

/** The flags by method; the half-window is read only for "hampel", given with another method #VALUE!. */
function flagsBy(args: string[], context: FunctionContext, values: number[], method: Method, threshold: number): CellValue[] | SpreadsheetError {
  if (method !== "hampel") {
    if (!isLeftOut(args, HALF_WINDOW_AT)) return VALUE_ERROR;
    return method === "mad" ? modifiedZFlags(values, threshold) : outlierFlags(values, method, threshold);
  }
  const halfWindow = optionalNumberArg(args, context, HALF_WINDOW_AT, HAMPEL_HALF_WINDOW);
  return typeof halfWindow === "number" ? hampelFlags(values, threshold, halfWindow) : halfWindow;
}

// OUTLIERS(values, [method], [threshold], [k])
const outliersHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const method = methodArg(args, context);
  if (isSpreadsheetErrorValue(method)) return method;
  const threshold = optionalNumberArg(args, context, THRESHOLD_AT, DEFAULT_THRESHOLDS[method]);
  if (typeof threshold !== "number") return threshold;
  const flags = flagsBy(args, context, series.values, method, threshold);
  return isSpreadsheetErrorValue(flags) ? flags : alongSeries(series, flags);
};

[
  {
    name: "ZSCORE",
    handler: zscoreHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Each value's distance from the mean in sample standard deviations, as pandas' (s - s.mean()) / s.std(); with by (group keys, one per point), within its group (its mean and deviation); spills (not an Excel function)",
    examples: ["ZSCORE(B2:B100)", "ZSCORE(C2:C100, A2:A100)"],
  },
  {
    name: "OUTLIERS",
    handler: outliersHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      'TRUE for each value outside the fences: threshold (default 1.5) interquartile ranges beyond the quartiles ("iqr", the default), threshold (default 3) standard deviations from the mean ("zscore"), a modified z-score 0.6745·(x − median)/MAD beyond threshold (default 3.5, "mad"), or more than threshold (default 3) times 1.4826 MADs from the median of the k (default 3) points either side ("hampel", as R pracma\'s hampel); spills (not an Excel function)',
    examples: ["OUTLIERS(B2:B100)", 'OUTLIERS(B2:B100, "zscore", 2.5)', 'OUTLIERS(B2:B100, "hampel", 3, 5)'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
