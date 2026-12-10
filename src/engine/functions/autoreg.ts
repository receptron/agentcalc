/**
 * AUTOREG: not an Excel or Google Sheets function; an autoregression fitted by conditional least squares and
 * its forecasts, as statsmodels' AutoReg. The series is read as AUTOCORREL reads it; the rules live in
 * autoreg-math.ts.
 */

import { fitsInSheet } from "../cellArray";
import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { AUTOREG_TRENDS, autoregTable, fitAutoregression, forecasts } from "./autoreg-math";
import { numberArg, optionalNumberArg, type Read } from "./table-args";
import { seriesArg } from "./time-series";
import { wordArg } from "./wordArg";

const DEFAULT_HORIZON = 1;
const LABEL_AND_VALUE = 2;

/** A count, truncated; one below 0 is #NUM!. */
function countArg(read: Read<number>): Read<number> {
  if (isSpreadsheetErrorValue(read)) return read;
  const count = Math.trunc(read);
  return count >= 0 ? count : NUM_ERROR;
}

/** lags and horizon, the horizon 1 when left out and #NUM! when its table would not fit a sheet. */
function counts(args: string[], context: FunctionContext): Read<{ lags: number; horizon: number }> {
  const lags = countArg(numberArg(args, context, 1));
  if (isSpreadsheetErrorValue(lags)) return lags;
  const horizon = countArg(optionalNumberArg(args, context, 2, DEFAULT_HORIZON));
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  return fitsInSheet(horizon + lags, LABEL_AND_VALUE) ? { lags, horizon } : NUM_ERROR;
}

// AUTOREG(series, lags, [horizon], [trend])
const autoregHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const read = counts(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const trend = wordArg(args, context, 3, AUTOREG_TRENDS, "c");
  if (isSpreadsheetErrorValue(trend)) return trend;
  const fit = fitAutoregression(series.values, read.lags, trend);
  return isSpreadsheetErrorValue(fit) ? fit : autoregTable(fit, forecasts(fit, series.values, read.horizon));
};

functionRegistry.register({
  name: "AUTOREG",
  handler: autoregHandler,
  minArgs: 2,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    'Fits an autoregression by conditional least squares, as statsmodels\' AutoReg, with trend "c" (the default), "n", "t" or "ct": spills each coefficient beside its name (const, trend, y.L1 …) and then the forecasts for the next horizon points (1 when left out) (not an Excel function)',
  examples: ["AUTOREG(B2:B100, 2, 12)", 'AUTOREG(B2:B100, 1, 6, "ct")'],
});
