/**
 * WHITTAKER(values, lambda, [order]): not an Excel function; Whittaker-Henderson smoothing of an evenly spaced
 * series, as scipy's signal.whittaker_henderson with a given λ. The rules live in whittaker-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { optionalNumberArg, numberArg } from "./table-args";
import { alongSeries, seriesArg } from "./time-series";
import { fitsWorkLimit, whittaker } from "./whittaker-math";

const LAMBDA_AT = 1;
const ORDER_AT = 2;
const DEFAULT_ORDER = 2;

// WHITTAKER(values, lambda, [order])
const whittakerHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const lambda = numberArg(args, context, LAMBDA_AT);
  if (isSpreadsheetErrorValue(lambda)) return lambda;
  const order = optionalNumberArg(args, context, ORDER_AT, DEFAULT_ORDER);
  if (isSpreadsheetErrorValue(order)) return order;
  const count = series.values.length;
  const fits =
    lambda >= 0 && Number.isFinite(lambda) && Number.isInteger(order) && order >= 1 && count > order && (lambda === 0 || fitsWorkLimit(count, order));
  return fits ? alongSeries(series, whittaker(series.values, lambda, order).map(finiteOrNum)) : NUM_ERROR;
};

functionRegistry.register({
  name: "WHITTAKER",
  handler: whittakerHandler,
  minArgs: 2,
  maxArgs: 3,
  category: "Statistical",
  spills: true,
  description:
    "Whittaker-Henderson smoothing of an evenly spaced series, as scipy's signal.whittaker_henderson with a given lambda: the series closest to values with a penalty of lambda (0 or more) times the summed squared differences of order (a whole number, default 2, where the penalty makes it the Hodrick-Prescott filter); spills one value per point, along the series (not an Excel function)",
  examples: ["WHITTAKER(B2:B200, 1600)", "WHITTAKER(B2:B200, 100, 3)"],
});
