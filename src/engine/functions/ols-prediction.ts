/**
 * OLS.PREDICT: not an Excel or Google Sheets function; statsmodels' `get_prediction(exog).summary_frame(alpha)`
 * of a least-squares fit. known_y, known_x and const are read as OLS reads them, new_x as TREND reads
 * it; the rules live in ols-prediction-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { RegressionData } from "./linest-math";
import { defaultNewXs, gridArg, newXs, predictions } from "./linest";
import { olsData } from "./ols";
import { alphaOrError, DEFAULT_ALPHA, PREDICTION_HEADER, predictionModel, predictionRow } from "./ols-prediction-math";
import { isLeftOut, optionalNumberArg } from "./table-args";

/** The new x points, one value per variable each, in the order TREND lays out its answers; a new_x
 *  of the wrong shape is TREND's #REF!. */
function newPoints(args: string[], context: FunctionContext, data: RegressionData): number[][] | SpreadsheetError {
  const grid = newXs(isLeftOut(args, 2) ? defaultNewXs(args, context) : gridArg(requiredArg(context, args, 2), context));
  if (isSpreadsheetErrorValue(grid)) return grid;
  const points: number[][] = [];
  const laidOut = predictions(data, grid, (xs) => points.push(xs));
  return isSpreadsheetErrorValue(laidOut) ? laidOut : points;
}

// OLS.PREDICT(known_y, [known_x], [new_x], [alpha], [const])
const predictHandler: FunctionHandler = (args, context) => {
  const read = olsData(args, context, null, 4);
  if (isSpreadsheetErrorValue(read)) return read;
  const points = newPoints(args, context, read.data);
  if (isSpreadsheetErrorValue(points)) return points;
  const alpha = optionalNumberArg(args, context, 3, DEFAULT_ALPHA);
  const checked = isSpreadsheetErrorValue(alpha) ? alpha : alphaOrError(alpha);
  if (isSpreadsheetErrorValue(checked)) return checked;
  const model = predictionModel(read.data, read.withConstant);
  return [PREDICTION_HEADER, ...points.map((xs) => predictionRow(model, xs, checked))];
};

functionRegistry.register({
  name: "OLS.PREDICT",
  handler: predictHandler,
  minArgs: 1,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    "The least-squares fit's prediction at each new x (known_x when new_x is left out) as statsmodels' get_prediction().summary_frame(alpha): a header row, then per point the mean, its standard error, the mean's interval and the interval for a new observation, at 1 − alpha (alpha 0.05 when left out); spills (not an Excel function)",
  examples: ["OLS.PREDICT(B2:B100, C2:E100, G2:I10)", "OLS.PREDICT(B2:B100, C2:C100, 20, 0.1)"],
});
