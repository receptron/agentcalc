/**
 * ADDRESS(row_num, column_num, [abs_num], [a1], [sheet_text]).
 */

import { functionRegistry, numberArgument, requiredArg, toString, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { logicalOf } from "../logicalValues";
import { addressText } from "./address-math";

const DEFAULT_ABS = 1;

const addressHandler: FunctionHandler = (args, context) => {
  const row = numberArgument(requiredArg(context, args, 0), context);
  const column = numberArgument(requiredArg(context, args, 1), context);
  const absNum = args[2] === undefined || args[2].trim() === "" ? DEFAULT_ABS : numberArgument(args[2], context);
  const isA1 = args[3] === undefined || args[3].trim() === "" ? true : logicalOf(context.evaluateFormula(args[3]));
  if (isSpreadsheetErrorValue(isA1)) return isA1;
  // A blank cell given as sheet_text is empty text, not the 0 a blank reads as elsewhere.
  const sheet = args[4] === undefined ? undefined : context.isBlankReference?.(args[4]) === true ? "" : context.evaluateFormula(args[4]);
  if (isSpreadsheetErrorValue(sheet)) return sheet;
  return addressText(row, column, absNum, isA1, sheet === undefined ? undefined : toString(sheet));
};

functionRegistry.register({
  name: "ADDRESS",
  handler: addressHandler,
  minArgs: 2,
  maxArgs: 5,
  description: "Returns a cell reference as text, from a row and column number",
  examples: ["ADDRESS(2, 3)", 'ADDRESS(2, 3, 1, FALSE, "Sheet 2")'],
  category: "Lookup & Reference",
});
