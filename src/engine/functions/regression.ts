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
import { fitDataError, fitGrids, gridReadUnlessOversized, isGridRead, trendOverTable, type GridRead } from "./linest";
import { withTableRead } from "./tableReadServed";
import { callParts } from "../unionCalls";
import { CELL_FREE_CALLS, isCellFreeChoice } from "../aggregateCalculated";
import { blankedLiterals } from "../percentOperator";
import { writtenNames } from "../calledText";
import { asRegressionFailure } from "./regressionFailure";
import { isRangeNumber, toScalarNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { blankReferenceAnswer } from "../blankReferenceArgument";
import { propagatedError } from "../formulaError";
import type { NumericPairs } from "./numericPairs";
import { isSoleReference } from "../spillCandidate";
import { cellsOf } from "../cellArray";
import { oversizedCells } from "./pairSides";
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
  // A failed new_x fails TREND with its own error, past the #VALUE! a written error is read as.
  if (only.failed === true && isSpreadsheetErrorValue(only.value)) throw propagatedError(only.value.code);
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

// Choosing calls, catchers included, whose choice over literals and draws answers one value.
const DECIDED_AHEAD: ReadonlySet<string> = new Set(["IF", "CHOOSE", "IFERROR", "IFNA", "IFS", "SWITCH"]);
const NEW_X_CALLS: ReadonlySet<string> = new Set([...CELL_FREE_CALLS, ...DECIDED_AHEAD, "NA"]);
const ARRAY_CONSTANT = "{";

/** Whether new x is a choosing call written only with literals other than arrays, operators and the cell-free
 *  choosing, logical and drawing calls: it reads no cell and answers one value, so calculating it once as a value is
 *  every reading TREND makes of it. */
function decidesAhead(arg: string): boolean {
  const name = callParts(arg)?.name.toUpperCase();
  if (name === undefined || !DECIDED_AHEAD.has(name) || blankedLiterals(arg).includes(ARRAY_CONSTANT) || !isCellFreeChoice(arg, NEW_X_CALLS)) return false;
  // A space before a call's bracket is read by the choosing path but not by evaluateFormula.
  return writtenNames(arg).every((written) => written.callOpen === -1 || written.callOpen === written.end);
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
  if (isSpreadsheetErrorValue(grids)) return grids;
  const dataError = fitDataError(grids);
  if (dataError) return dataError;
  const knownYs = valuesOf(requiredArg(context, args, 0), grids.yGrid, context);
  const knownXArg = args[1]?.trim();
  const knownXs = knownXArg ? valuesOf(knownXArg, grids.xGrid, context) : defaultKnownXs(knownYs.length);
  const withConstant = withConstantArg(args, context);
  return typeof withConstant === "boolean" ? trendAt(knownYs, knownXs, newX, withConstant) : withConstant;
}

/** TREND: at one new x as before, and at a table of new x (or known_x, when new_x is left out) a table. A choosing
 *  call of literals and draws as new x is calculated once, as one value. */
const trendHandler: FunctionHandler = (args, context) => {
  const newXArg = args[2]?.trim();
  if (newXArg && decidesAhead(newXArg)) return trendAtNewX(args, context, asRegressionFailure(toScalarNumber(context.evaluateFormula(newXArg), context)));
  const read = newXArg && context.getRangeGrid ? gridReadUnlessOversized(newXArg, context) : null;
  if (read && !isGridRead(read)) return trendOverTable(args, context, read);
  const grid = read?.grid ?? null;
  const isOneValue = newXArg !== undefined && newXArg !== "" && (grid === null || (grid.length === 1 && grid[0]?.length === 1));
  return isOneValue ? trendAtOneX(args, context, read) : trendOverTable(args, context, grid);
};

/** A covariance argument's values: a reference's or a table's cells, or the value written (`COVAR(1,2)` pairs 1 with 2). */
const covarianceSides =
  (context: FunctionContext) =>
  (arg: string): CellValue[] =>
    isSoleReference(arg) || answersTable(arg) ? blankAwareRangeReader(context)(arg) : cellsOf(context.evaluateFormula(arg));

/** The first error an argument holds as the covariances read it, a reference too large to lay out by its stored cells. */
function argumentError(arg: string, context: FunctionContext): SpreadsheetError | undefined {
  const stored = oversizedCells(arg, context);
  const values = stored ? stored.values : collectArgumentValues([arg], context, blankAwareRangeReader(context)).map(({ value }) => value);
  return values.find(isSpreadsheetErrorValue);
}

/** A covariance: an argument naming one blank cell is #VALUE!, after an error in the range before it. */
const covarianceHandler = (rule: (pairs: NumericPairs) => number | SpreadsheetError): FunctionHandler => {
  const paired = pairedHandler(rule, covarianceSides);
  return (args, context) => {
    const errorAmong = (before: string[]): SpreadsheetError | undefined =>
      before.map((arg) => argumentError(arg, context)).find((error) => error !== undefined);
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
