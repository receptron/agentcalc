/**
 * CHOOSE and SWITCH. Only the argument chosen is evaluated, as in Excel, so an error in another
 * one does not reach the answer. The choices live in choose-math.ts.
 */

import { answerArgumentWhole, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { NA_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { chosenPosition, isSwitchMatch, switchCases, type SwitchCases } from "./choose-math";
import { numberArg } from "./table-args";

const MAX_CHOOSE_ARGS = 255;
// Excel: an expression and up to 126 value / result pairs, plus the default.
const MAX_SWITCH_ARGS = 254;

const valueAt = (args: string[], context: FunctionContext, index: number): CellValue => context.evaluateFormula(requiredArg(context, args, index));

/** The argument at `index` handed back as the answer, a table included: one written empty is 0. */
const answerAt = (args: string[], context: FunctionContext, index: number): FormulaValue => answerArgumentWhole(context, requiredArg(context, args, index));

/** CHOOSE(index_num, value1, [value2], …). */
const chooseHandler: FunctionHandler = (args, context) => {
  const index = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(index)) return index;
  const position = chosenPosition(index, args.length - 1);
  return isSpreadsheetErrorValue(position) ? position : answerAt(args, context, position + 1);
};

/** Where the result of the first case equal to `value` is, an error met among the case values, or
 *  undefined when no case matches. A case value is evaluated only until one matches. */
function matchedResultAt(args: string[], context: FunctionContext, value: CellValue, pairs: SwitchCases["pairs"]): number | SpreadsheetError | undefined {
  const [first, ...rest] = pairs;
  if (!first) return undefined;
  const candidate = valueAt(args, context, first.valueAt);
  if (isSpreadsheetErrorValue(candidate)) return candidate;
  return isSwitchMatch(value, candidate) ? first.resultAt : matchedResultAt(args, context, value, rest);
}

/** SWITCH(expression, value1, result1, [value2, result2], …, [default]). */
const switchHandler: FunctionHandler = (args, context) => {
  const value = valueAt(args, context, 0);
  if (isSpreadsheetErrorValue(value)) return value;
  const { pairs, defaultAt } = switchCases(args.length);
  const resultAt = matchedResultAt(args, context, value, pairs);
  if (isSpreadsheetErrorValue(resultAt)) return resultAt;
  if (resultAt !== undefined) return answerAt(args, context, resultAt);
  return defaultAt === undefined ? NA_ERROR : answerAt(args, context, defaultAt);
};

functionRegistry.register({
  name: "CHOOSE",
  readsTrailingEmpty: true,
  handler: chooseHandler,
  minArgs: 2,
  maxArgs: MAX_CHOOSE_ARGS,
  description: "Returns the value at a position in a list of values",
  examples: ['CHOOSE(2, "Low", "Mid", "High")', 'CHOOSE(WEEKDAY(A1), "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")'],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "SWITCH",
  readsTrailingEmpty: true,
  handler: switchHandler,
  minArgs: 3,
  maxArgs: MAX_SWITCH_ARGS,
  description: "Returns the result for the first value equal to the expression, or a default (#N/A without one)",
  examples: ['SWITCH(A1, 1, "One", 2, "Two", "Other")'],
  category: "Logical",
});
