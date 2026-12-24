/**
 * SHEET.MISSING(expression): an operator expression with a missing sheet's reference among its operands, its errors
 * each that reference's #REF! (missingSheetOperands.ts). Written by the engine, never by a formula.
 */

import { argumentArrayOperands } from "../arrayExpression";
import { answersTable, CALL_NAMES, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { invalidRefError, isFormulaError } from "../formulaError";
import { MISSING_SHEET_CALL } from "../boundNames";
import { asRefError } from "../missingSheetOperands";
import type { FormulaValue } from "../types";

/** The expression's table, each error in it #REF!. */
const tableAnswered = (expression: string, context: FunctionContext): FormulaValue => {
  const value = (context.evaluateValue ?? context.evaluateFormula)(expression);
  return Array.isArray(value) ? value.map((row) => row.map(asRefError)) : asRefError(value);
};

/** The expression's one value, an error in it #REF!; a calculation that fails, failing as the reference's read does. */
function valueAnswered(expression: string, context: FunctionContext): FormulaValue {
  const read = context.evaluateOrFail ?? context.evaluateFormula;
  try {
    return asRefError(read(expression));
  } catch (failure) {
    if (isFormulaError(failure)) throw invalidRefError(expression);
    throw failure;
  }
}

const missingSheetHandler: FunctionHandler = (args, context): FormulaValue => {
  const expression = requiredArg(context, args, 0);
  return answersTable(expression) ? tableAnswered(expression, context) : valueAnswered(expression, context);
};

functionRegistry.register({
  name: MISSING_SHEET_CALL,
  handler: missingSheetHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "An operator expression with a missing sheet's reference among its operands, each error read as #REF!; written by the engine, not by a formula",
  category: "Lookup & Reference",
  spills: true,
  // Only an expression over a table answers one; any other is one value, read in turn as the expression's own would be.
  answersTableFor: (call) => argumentArrayOperands(call, CALL_NAMES).length > 0,
  internal: true,
});
