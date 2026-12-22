/**
 * CROSTON: not an Excel or Google Sheets function; statsforecast's intermittent-demand models. The series is one
 * row or one column of numbers at or above 0, read as ARIMA reads it, with no point missing. The rules live in
 * croston-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { horizonArg, pointsArg } from "./arima";
import { enoughPoints } from "./arima-args-math";
import { CROSTON_METHODS, crostonForecast, OPTIMIZED_METHODS, type CrostonMethod, type CrostonSmoothing } from "./croston-math";
import { isLeftOut, optionalNumbersArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const METHOD_AT = 1;
const HORIZON_AT = 2;
const ALPHA_AT = 3;
const DEFAULT_ALPHA = 0.1;
const MAX_SMOOTHINGS = 2;

/** Demands: every point a number at or above 0 (a missing point #VALUE!, a negative one #NUM!). */
function demandsArg(args: string[], context: FunctionContext): Read<number[]> {
  const points = pointsArg(args, context);
  if (isSpreadsheetErrorValue(points)) return points;
  const values = points.values.filter((value): value is number => value !== null);
  if (values.length !== points.values.length) return VALUE_ERROR;
  return enoughPoints(values, 1) ?? (values.every((value) => value >= 0) ? values : NUM_ERROR);
}

/** alpha: one smoothing for sizes and intervals (probability, for TSB), or two, each above 0 and at most 1; 0.1
 *  when left out, and #VALUE! for the methods that search for their own. */
function smoothingArg(args: string[], context: FunctionContext, method: CrostonMethod): Read<CrostonSmoothing> {
  if (OPTIMIZED_METHODS.includes(method) && !isLeftOut(args, ALPHA_AT)) return VALUE_ERROR;
  const alphas = optionalNumbersArg(args, context, ALPHA_AT, DEFAULT_ALPHA);
  if (isSpreadsheetErrorValue(alphas)) return alphas;
  const [demand, interval = demand] = alphas;
  if (demand === undefined || alphas.length > MAX_SMOOTHINGS) return VALUE_ERROR;
  return alphas.every((alpha) => alpha > 0 && alpha <= 1) ? { demand, interval } : NUM_ERROR;
}

// CROSTON(values, [method], [horizon], [alpha])
const crostonHandler: FunctionHandler = (args, context) => {
  const values = demandsArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const method = wordArg(args, context, METHOD_AT, CROSTON_METHODS, "classic");
  if (isSpreadsheetErrorValue(method)) return method;
  const horizon = horizonArg(args, context, HORIZON_AT);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const smoothing = smoothingArg(args, context, method);
  if (isSpreadsheetErrorValue(smoothing)) return smoothing;
  const forecast = crostonForecast(values, method, smoothing);
  return Array.from({ length: horizon }, () => [forecast]);
};

functionRegistry.register({
  name: "CROSTON",
  handler: crostonHandler,
  minArgs: 1,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    'Forecasts intermittent demand (a series of counts or sizes with many zeros) as statsforecast does: method "classic" (Croston, the default), "sba" (Syntetos-Boylan, classic times 1 − α/2), "optimized" (each smoothing chosen in 0.1..0.3), "tsb" (Teunter-Syntetos-Babai, the demand probability times the size) or "adida" (aggregate by the mean interval, forecast, share out); alpha 0.1 by default, or two values for sizes then intervals (TSB: probability); spills the flat forecast for horizon steps, 1 by default (not an Excel function)',
  examples: ["CROSTON(B2:B60)", 'CROSTON(B2:B60, "tsb", 6, {0.2, 0.1})'],
});
