/**
 * HAMILTON.FILTER(values, [h], [p]): not an Excel function; Hamilton's regression trend-cycle decomposition, as
 * statsmodels' tsa.filters.hamilton_filter. The rules live in hamilton-filter-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fitsWorkLimit, hamiltonFilter, type TrendCycle } from "./hamilton-filter-math";
import { optionalNumberArg } from "./table-args";
import { seriesArg } from "./time-series";

const HORIZON_AT = 1;
const LAGS_AT = 2;
// Hamilton's recommendation for quarterly data, statsmodels' defaults.
const DEFAULT_HORIZON = 8;
const DEFAULT_LAGS = 4;

const isCount = (value: number): boolean => Number.isInteger(value) && value >= 1;

/** A header and one row per value, the first h + p − 1 without a regression #N/A. */
const trendCycleRows = ({ trend, cycle }: TrendCycle, size: number): CellValue[][] => {
  const missing = size - trend.length;
  const row = (at: number): CellValue[] => (at < missing ? [NA_ERROR, NA_ERROR] : [trend[at - missing] ?? 0, cycle[at - missing] ?? 0].map(finiteOrNum));
  return [["trend", "cycle"], ...Array.from({ length: size }, (_, at) => row(at))];
};

// HAMILTON.FILTER(values, [h], [p])
const hamiltonHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const horizon = optionalNumberArg(args, context, HORIZON_AT, DEFAULT_HORIZON);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const lags = optionalNumberArg(args, context, LAGS_AT, DEFAULT_LAGS);
  if (isSpreadsheetErrorValue(lags)) return lags;
  if (!isCount(horizon) || !isCount(lags) || series.values.length < 2 * lags + horizon) return NUM_ERROR;
  if (!fitsWorkLimit(series.values.length, horizon, lags)) return NUM_ERROR;
  const split = hamiltonFilter(series.values, horizon, lags);
  return isSpreadsheetErrorValue(split) ? split : trendCycleRows(split, series.values.length);
};

functionRegistry.register({
  name: "HAMILTON.FILTER",
  handler: hamiltonHandler,
  minArgs: 1,
  maxArgs: 3,
  category: "Statistical",
  spills: true,
  description:
    "Hamilton's (2018) regression trend-cycle decomposition, as statsmodels' hamilton_filter: the value h periods ahead (default 8) regressed on a constant and the p latest values (default 4); the fitted value is the trend and the residual the cycle. Spills a header and a trend, cycle row per value, #N/A for the first h + p − 1; needs 2p + h values (not an Excel function)",
  examples: ["HAMILTON.FILTER(B2:B200)", "HAMILTON.FILTER(B2:B400, 24, 12)"],
});
