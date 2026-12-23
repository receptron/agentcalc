/**
 * LOGIT, LOGIT.PREDICT and PROPENSITY: not Excel or Google Sheets functions; statsmodels' logistic regression
 * summary (`sm.Logit(y, X).fit()`) and its fitted probabilities, known_y a 0/1 outcome (PROPENSITY's treat). The
 * arguments are read as OLS reads them (and new_x as TREND reads it); the rules live in logit-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { RegressionData } from "./linest-math";
import { newXGrid, newXs, predictions } from "./linest";
import { fitLogit, isBinaryOutcome, logitDesign, logitSummary, probabilityAt, type LogitFit } from "./logit-math";
import { olsData } from "./ols";

interface FittedLogit {
  fit: LogitFit;
  exponents: number[];
}

/** The fit over the data: #NUM! for an outcome that is not 0 and 1 (both present), and for data
 *  separated perfectly or almost (no more observations than coefficients among them). */
function fitted(data: RegressionData, withConstant: boolean): FittedLogit | SpreadsheetError {
  if (!isBinaryOutcome(data.ys)) return NUM_ERROR;
  const { data: design, exponents } = logitDesign(data.ys, data.columns, withConstant);
  const fit = fitLogit(design);
  return isSpreadsheetErrorValue(fit) ? fit : { fit, exponents };
}

// LOGIT(known_y, [known_x], [const], [has_header])
const logitHandler: FunctionHandler = (args, context) => {
  const read = olsData(args, context, 3);
  if (isSpreadsheetErrorValue(read)) return read;
  const result = fitted(read.data, read.withConstant);
  if (isSpreadsheetErrorValue(result)) return result;
  return logitSummary({ ...result, ys: read.data.ys, withConstant: read.withConstant, yName: read.yName, names: read.names });
};

// LOGIT.PREDICT(known_y, [known_x], [new_x], [const]) and PROPENSITY(treat, covariates): the probability of 1 at each new x, laid out as TREND lays out its answers.
const predictHandler: FunctionHandler = (args, context) => {
  const read = olsData(args, context, null, 3);
  if (isSpreadsheetErrorValue(read)) return read;
  const grid = newXs(newXGrid(args, context, read.grids, 2));
  if (isSpreadsheetErrorValue(grid)) return grid;
  const result = fitted(read.data, read.withConstant);
  if (isSpreadsheetErrorValue(result)) return result;
  return predictions(read.data, grid, (xs) => probabilityAt(result.fit, result.exponents, read.withConstant, xs));
};

[
  {
    name: "LOGIT",
    handler: logitHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      "The logistic regression summary statsmodels gives for a 0/1 known_y: each coefficient (the constant first) with its standard error, z, p and 95% interval, then the pseudo r², log-likelihood, LL-Null, LLR p-value, observations and degrees of freedom; perfect separation is #NUM!; spills (not an Excel function)",
    examples: ["LOGIT(B2:B100, C2:E100)", "LOGIT(B1:B100, C1:E100, TRUE, TRUE)"],
  },
  {
    name: "LOGIT.PREDICT",
    handler: predictHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      "The probability of 1 the logistic regression of a 0/1 known_y gives at each new x (known_x when new_x is left out), laid out as TREND; spills (not an Excel function)",
    examples: ["LOGIT.PREDICT(B2:B100, C2:C100, C101:C110)"],
  },
  {
    name: "PROPENSITY",
    handler: predictHandler,
    minArgs: 2,
    maxArgs: 2,
    description:
      "Each row's propensity score: the probability of treat = 1 the logistic regression of the 0/1 treat on a constant and the covariates gives there, laid out as treat (LOGIT.PREDICT(treat, covariates)); spills (not an Excel function)",
    examples: ["PROPENSITY(C2:C500, D2:F500)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
