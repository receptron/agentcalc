/**
 * SHEET.MISSING(expression): an operator expression with a missing sheet's reference among its operands, its errors
 * each that reference's #REF! (missingSheetOperands.ts). Written by the engine, never by a formula.
 */

import { argumentArrayOperands } from "../arrayExpression";
import { CALL_NAMES, functionRegistry, requiredArg, type FunctionHandler } from "../registry";
import { MISSING_SHEET_CALL } from "../boundNames";
import { asRefError } from "../missingSheetOperands";
import type { FormulaValue } from "../types";

/** The expression's value, each error in it #REF!. The reader answers a failure in the expression as its error. */
const missingSheetHandler: FunctionHandler = (args, context): FormulaValue => {
  const value = (context.evaluateValue ?? context.evaluateFormula)(requiredArg(context, args, 0));
  return Array.isArray(value) ? value.map((row) => row.map(asRefError)) : asRefError(value);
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
