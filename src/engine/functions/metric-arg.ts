/** A distance metric argument, read by name as the clustering functions read it. */

import { requiredArg, type FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import { EUCLIDEAN, parseMetric, type Metric } from "./distance-metrics-math";
import { isLeftOut, type Read } from "./table-args";

/** A metric name at `at`, Euclidean when left out. */
export function metricArg(args: string[], context: FunctionContext, at: number): Read<Metric> {
  if (isLeftOut(args, at)) return EUCLIDEAN;
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (isSpreadsheetErrorValue(value)) return value;
  return typeof value === "string" ? parseMetric(value) : VALUE_ERROR;
}
