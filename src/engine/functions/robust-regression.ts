/**
 * RLM, QUANTREG and QUANTREG.PREDICT: not Excel or Google Sheets functions; statsmodels' robust linear
 * model (`RLM(y, X, M=norm).fit()`) and quantile regression (`QuantReg(y, X).fit(q)`), each over a
 * constant and the x columns. known_y and known_x are read as OLS reads them; the rules live in
 * rlm-math.ts, rlm-norms.ts and quantreg-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { withConstantColumn } from "./irls-math";
import { defaultNewXs, gridArg, newXs, predictions } from "./linest";
import { olsData, type OlsData } from "./ols";
import { alphaOrError, DEFAULT_ALPHA } from "./ols-prediction-math";
import { fitQuantile, QUANTILE_PREDICTION_HEADER, quantilePredictionRow, quantileSummary, type QuantileFit } from "./quantreg-math";
import { fitRobust, robustSummary } from "./rlm-math";
import { DEFAULT_TUNING, NORM_NAMES, normOf } from "./rlm-norms";
import { isLeftOut, numberArg, optionalNumberArg } from "./table-args";
import { wordArg } from "./wordArg";

// An argument index past every call's arguments: these fits always have a constant, which olsData reads as const left out.
const ALWAYS_CONSTANT = Number.MAX_SAFE_INTEGER;

const read = (args: string[], context: FunctionContext, headerAt: number | null): OlsData | SpreadsheetError =>
  olsData(args, context, headerAt, ALWAYS_CONSTANT);

/** A quantile strictly between 0 and 1, or #NUM!. */
function quantileArg(args: string[], context: FunctionContext, at: number): number | SpreadsheetError {
  const q = numberArg(args, context, at);
  if (isSpreadsheetErrorValue(q)) return q;
  return q > 0 && q < 1 ? q : NUM_ERROR;
}

// RLM(known_y, known_x, [norm], [tuning], [has_header])
const robustHandler: FunctionHandler = (args, context) => {
  const data = read(args, context, 4);
  if (isSpreadsheetErrorValue(data)) return data;
  const name = wordArg(args, context, 2, NORM_NAMES, "huber");
  if (isSpreadsheetErrorValue(name)) return name;
  const tuning = optionalNumberArg(args, context, 3, DEFAULT_TUNING[name]);
  if (isSpreadsheetErrorValue(tuning)) return tuning;
  if (!(tuning > 0)) return NUM_ERROR;
  const fit = fitRobust(normOf(name, tuning), withConstantColumn(data.data.ys, data.data.columns));
  return isSpreadsheetErrorValue(fit) ? fit : robustSummary(fit, data.yName, data.names);
};

/** The data, q at index 2 and the quantile regression over them. */
function quantileFit(args: string[], context: FunctionContext, headerAt: number | null): { data: OlsData; fit: QuantileFit } | SpreadsheetError {
  const data = read(args, context, headerAt);
  if (isSpreadsheetErrorValue(data)) return data;
  const q = quantileArg(args, context, 2);
  if (isSpreadsheetErrorValue(q)) return q;
  const fit = fitQuantile(withConstantColumn(data.data.ys, data.data.columns), q);
  return isSpreadsheetErrorValue(fit) ? fit : { data, fit };
}

// QUANTREG(known_y, known_x, q, [has_header])
const quantileHandler: FunctionHandler = (args, context) => {
  const answer = quantileFit(args, context, 3);
  return isSpreadsheetErrorValue(answer) ? answer : quantileSummary(answer.fit, answer.data.yName, answer.data.names);
};

// QUANTREG.PREDICT(known_y, known_x, q, [new_x], [alpha]): new_x read as OLS.PREDICT reads it.
const predictHandler: FunctionHandler = (args, context) => {
  const alpha = optionalNumberArg(args, context, 4, DEFAULT_ALPHA);
  const checked = isSpreadsheetErrorValue(alpha) ? alpha : alphaOrError(alpha);
  if (isSpreadsheetErrorValue(checked)) return checked;
  const answer = quantileFit(args, context, null);
  if (isSpreadsheetErrorValue(answer)) return answer;
  const grid = newXs(isLeftOut(args, 3) ? defaultNewXs(args, context) : gridArg(requiredArg(context, args, 3), context));
  if (isSpreadsheetErrorValue(grid)) return grid;
  const rows: ReturnType<typeof quantilePredictionRow>[] = [];
  const laidOut = predictions(answer.data.data, grid, (xs) => rows.push(quantilePredictionRow(answer.fit, xs, checked)));
  return isSpreadsheetErrorValue(laidOut) ? laidOut : [QUANTILE_PREDICTION_HEADER, ...rows];
};

[
  {
    name: "RLM",
    handler: robustHandler,
    minArgs: 2,
    maxArgs: 5,
    description:
      'The robust linear model statsmodels\' RLM fits by iteratively reweighted least squares, norm "huber" (the default, t = 1.345) or "bisquare" (c = 4.685), tuning replacing the constant: each coefficient (the constant first) with its H1 standard error, z, p and 95% interval, then the scale, iterations, observations and degrees of freedom; spills (not an Excel function)',
    examples: ["RLM(B2:B100, C2:E100)", 'RLM(B1:B100, C1:E100, "bisquare", , TRUE)'],
  },
  {
    name: "QUANTREG",
    handler: quantileHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      "The quantile regression statsmodels' QuantReg fits at quantile q (between 0 and 1): each coefficient (the constant first) with its robust standard error (Epanechnikov kernel, Hall-Sheather bandwidth), t, p and 95% interval, then the pseudo R², bandwidth, sparsity, observations and degrees of freedom; spills (not an Excel function)",
    examples: ["QUANTREG(B2:B100, C2:E100, 0.9)", "QUANTREG(B1:B100, C1:C100, 0.5, TRUE)"],
  },
  {
    name: "QUANTREG.PREDICT",
    handler: predictHandler,
    minArgs: 3,
    maxArgs: 5,
    description:
      "The quantile regression's fitted quantile at each new x (known_x when new_x is left out): a header row, then per point the value, its standard error and its interval at 1 − alpha (0.05 when left out); spills (not an Excel function)",
    examples: ["QUANTREG.PREDICT(B2:B100, C2:C100, 0.9, G2:G10)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
