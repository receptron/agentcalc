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
import { fitDataError, fitGrids, gridRead, trendOverTable, type GridRead } from "./linest";
import { withTableRead } from "./tableReadServed";
import { chosenOf } from "./chosenArgument";
import { callParts } from "../unionCalls";
import { CHOICE_OUTCOMES } from "../choiceOutcome";
import { CATCHERS, type ChosenReading } from "../chosenReading";
import { isCellArray } from "../cellArray";
import { asRegressionFailure } from "./regressionFailure";
import { isRangeNumber, toScalarNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { blankReferenceAnswer } from "../blankReferenceArgument";
import type { NumericPairs } from "./numericPairs";
import { isSoleReference } from "../spillCandidate";
import { cellsOf } from "../cellArray";
import type { CellValue, FormulaValue } from "../types";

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
  if (only.isScalar) return toScalarNumber(only.value, context);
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

/** An argument read as values keeping blanks, answered from the table `grid` it was read as where the two agree. */
const valuesOf = (arg: string, grid: CellValue[][] | null, context: FunctionContext): CellValue[] =>
  blankAwareRangeReader(grid === null ? context : withTableRead(context, arg, grid))(arg);

/** New x as its choosing calls decide it, each decided once: the argument chosen, written in its place, or the one
 *  value chosen. Any other text, and a choice no one value decides, is itself. */
type DecidedNewX = { readonly text: string } | { readonly value: CellValue };

/** Whether what a choosing call chose reads alike in its place and through the call. A catcher's own first argument
 *  does not: through the call it is read as a table cell (a text, a logical or a blank one is #VALUE! there). */
function readsAsChosen(name: string, firstArg: string, chosen: ChosenReading): boolean {
  if (!CATCHERS.has(name)) return chosen.kind === "argument" || !isCellArray(chosen.value);
  return chosen.kind === "argument" ? chosen.text.trim() !== firstArg.trim() : typeof chosen.value === "number";
}

function decidedNewX(arg: string, context: FunctionContext): DecidedNewX {
  const call = callParts(arg);
  if (call === null || CHOICE_OUTCOMES[call.name] === undefined) return { text: arg };
  const chosen = chosenOf(arg, context);
  if (chosen === null || !readsAsChosen(call.name, call.args[0] ?? "", chosen)) return { text: arg };
  return chosen.kind === "argument" ? decidedNewX(chosen.text.trim(), context) : { value: chosen.value };
}

/** TREND at one new x, `newXRead` the table new_x was read as: each argument is calculated once, its table reading
 *  answering its reading as values or as one value where the two agree. */
function trendAtOneX(args: string[], context: FunctionContext, newXRead: GridRead | null): FormulaValue {
  const newXArg = requiredArg(context, args, 2);
  return trendAtNewX(args, context, singleNewX(newXArg, newXRead === null ? context : withTableRead(context, newXArg, newXRead.grid, newXRead.failure)));
}

/** TREND at the one new x `newX` already read. */
function trendAtNewX(args: string[], context: FunctionContext, newX: number | SpreadsheetError): FormulaValue {
  if (typeof newX !== "number") return newX;
  const grids = fitGrids(args, context);
  const dataError = fitDataError(grids);
  if (dataError) return dataError;
  const knownYs = valuesOf(requiredArg(context, args, 0), grids.yGrid, context);
  const knownXArg = args[1]?.trim();
  const knownXs = knownXArg ? valuesOf(knownXArg, grids.xGrid, context) : defaultKnownXs(knownYs.length);
  const withConstant = withConstantArg(args, context);
  return typeof withConstant === "boolean" ? trendAt(knownYs, knownXs, newX, withConstant) : withConstant;
}

/** TREND: at one new x as before, and at a table of new x (or known_x, when new_x is left out) a table. A choosing
 *  call as new x is decided once, and what it chooses read in its place. */
const trendHandler: FunctionHandler = (args, context) => {
  const writtenNewX = args[2]?.trim();
  const decided = writtenNewX ? decidedNewX(writtenNewX, context) : null;
  if (decided !== null && "value" in decided) return trendAtNewX(args, context, asRegressionFailure(toScalarNumber(decided.value, context)));
  const newXArg = decided?.text ?? writtenNewX;
  const readArgs = decided === null ? args : args.map((arg, place) => (place === 2 ? (newXArg ?? arg) : arg));
  const read = newXArg && context.getRangeGrid ? gridRead(newXArg, context) : null;
  const grid = read?.grid ?? null;
  const isOneValue = newXArg !== undefined && newXArg !== "" && (grid === null || (grid.length === 1 && grid[0]?.length === 1));
  return isOneValue ? trendAtOneX(readArgs, context, read) : trendOverTable(readArgs, context, grid);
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
