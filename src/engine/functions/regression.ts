/**
 * Regression and covariance functions: FORECAST.LINEAR, TREND (at several new x through linest.ts), STEYX,
 * COVARIANCE.S/.P. The rules live in regression-math.ts; this file reads the arguments.
 */

import {
  answersTable,
  flagArgument,
  blankAwareRangeReader,
  functionRegistry,
  requiredArg,
  toNumber,
  type FunctionContext,
  type FunctionHandler,
} from "../registry";
import { collectArgumentValues } from "./statistical";
import { pairedHandler, pairsFrom, scalarArg } from "./statistical-analysis";
import { defaultKnownXs, forecastLinear, populationCovariance, sampleCovariance, standardErrorOfEstimate, trendAt } from "./regression-math";
import { fitDataError, gridArg, trendOverTable } from "./linest";
import { asRegressionFailure } from "./regressionFailure";
import { dayFirst, isRangeNumber, toScalarNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { blankReferenceAnswer } from "../blankReferenceArgument";
import type { NumericPairs } from "./numericPairs";
import { isSoleReference } from "../spillCandidate";
import { cellsOf } from "../cellArray";
import type { CellValue } from "../types";

const forecastHandler: FunctionHandler = (args, context) => {
  const x = scalarArg(args, context, 0);
  if (typeof x !== "number") return x;
  const pairs = pairsFrom(args, context, 1);
  return "ys" in pairs ? forecastLinear(pairs, x) : pairs;
};

/** TREND's new_x: one value. A range of several cells asks for an array, which a cell cannot hold. */
function newXValue(arg: string, context: FunctionContext): number | SpreadsheetError {
  const [only, ...rest] = collectArgumentValues([arg], context, blankAwareRangeReader(context));
  if (only === undefined || rest.length > 0) return VALUE_ERROR;
  if (only.isScalar) return toScalarNumber(only.value, dayFirst(context));
  if (isSpreadsheetErrorValue(only.value)) return only.value;
  return isRangeNumber(only.value) ? toNumber(only.value) : VALUE_ERROR;
}

/** TREND's one new x, an error read as #VALUE!. */
const singleNewX = (arg: string, context: FunctionContext): number | SpreadsheetError => asRegressionFailure(newXValue(arg, context));

/** TREND's const: TRUE unless given; an error is #VALUE!. */
function withConstantArg(args: string[], context: FunctionContext): boolean | SpreadsheetError {
  const arg = args[3]?.trim();
  return arg ? asRegressionFailure(flagArgument(arg, context)) : true;
}

/** TREND at one new x. */
const trendAtOneX: FunctionHandler = (args, context) => {
  const newX = singleNewX(requiredArg(context, args, 2), context);
  if (typeof newX !== "number") return newX;
  const dataError = fitDataError(args, context);
  if (dataError) return dataError;
  const readRaw = blankAwareRangeReader(context);
  const knownYs = readRaw(requiredArg(context, args, 0));
  const knownXArg = args[1]?.trim();
  const knownXs = knownXArg ? readRaw(knownXArg) : defaultKnownXs(knownYs.length);
  const withConstant = withConstantArg(args, context);
  return typeof withConstant === "boolean" ? trendAt(knownYs, knownXs, newX, withConstant) : withConstant;
};

/** TREND: at one new x as before, and at a table of new x (or known_x, when new_x is left out) a table. */
const trendHandler: FunctionHandler = (args, context) => {
  const newXArg = args[2]?.trim();
  const grid = newXArg && context.getRangeGrid ? gridArg(newXArg, context) : null;
  const isOneValue = newXArg !== undefined && newXArg !== "" && (grid === null || (grid.length === 1 && grid[0]?.length === 1));
  return isOneValue ? trendAtOneX(args, context) : trendOverTable(args, context);
};

/** A covariance argument's values: a reference's or a table's cells, or the value written (`COVAR(1,2)` pairs 1 with 2). */
const covarianceSides =
  (context: FunctionContext) =>
  (arg: string): CellValue[] =>
    isSoleReference(arg) || answersTable(arg) ? blankAwareRangeReader(context)(arg) : cellsOf(context.evaluateFormula(arg));

/** A covariance: an argument naming one blank cell is #VALUE!, after an error in the range before it. */
const covarianceHandler = (rule: (pairs: NumericPairs) => number | SpreadsheetError): FunctionHandler => {
  const paired = pairedHandler(rule, covarianceSides);
  return (args, context) => {
    const errorAmong = (before: string[]): SpreadsheetError | undefined =>
      collectArgumentValues(before, context, blankAwareRangeReader(context))
        .map(({ value }) => value)
        .find(isSpreadsheetErrorValue);
    return blankReferenceAnswer(args, context.isBlankReference, errorAmong) ?? paired(args, context);
  };
};

const REGRESSION_FUNCTIONS = [
  {
    name: "FORECAST.LINEAR",
    handler: forecastHandler,
    minArgs: 3,
    maxArgs: 3,
    description: "Returns the value of the least-squares line through known_y and known_x at x",
    examples: ["FORECAST.LINEAR(30, B2:B20, A2:A20)"],
  },
  {
    name: "TREND",
    handler: trendHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      "Returns the least-squares fit's value at each new x, over one or more x variables (known_x defaults to 1, 2, 3, …, new_x to known_x; const FALSE fits through the origin); spills",
    examples: ["TREND(B2:B20, A2:A20, 30)", "TREND(B2:B20, , 21)", "TREND(C2:C20, A2:B20, A21:B23)"],
    spills: true,
  },
  {
    name: "STEYX",
    handler: pairedHandler(standardErrorOfEstimate),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the standard error of the y predicted by the least-squares line",
    examples: ["STEYX(B2:B20, A2:A20)"],
  },
  {
    name: "COVARIANCE.P",
    handler: covarianceHandler(populationCovariance),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the population covariance of two ranges",
    examples: ["COVARIANCE.P(A2:A20, B2:B20)"],
  },
  {
    name: "COVARIANCE.S",
    handler: covarianceHandler(sampleCovariance),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the sample covariance of two ranges",
    examples: ["COVARIANCE.S(A2:A20, B2:B20)"],
  },
];

REGRESSION_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
