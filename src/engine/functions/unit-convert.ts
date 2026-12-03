/**
 * CONVERT: a number from one unit to another of the same kind.
 */

import { functionRegistry, requiredArg, toString, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { convertUnits } from "../unitConversion";
import { argumentValue, strictNumber } from "./engineeringArguments";

/** A unit's name as written: the value's text, or the error it holds. */
function unitName(arg: string, context: FunctionContext): string | SpreadsheetError {
  const value = argumentValue(arg, context);
  if (isSpreadsheetErrorValue(value)) return value;
  return Array.isArray(value) ? VALUE_ERROR : toString(value);
}

const convertHandler: FunctionHandler = (args, context) => {
  const value = strictNumber(requiredArg(context, args, 0), context);
  if (isSpreadsheetErrorValue(value)) return value;
  const from = unitName(requiredArg(context, args, 1), context);
  if (isSpreadsheetErrorValue(from)) return from;
  const to = unitName(requiredArg(context, args, 2), context);
  return isSpreadsheetErrorValue(to) ? to : convertUnits(value, from, to);
};

functionRegistry.register({
  name: "CONVERT",
  category: "Engineering",
  handler: convertHandler,
  minArgs: 3,
  maxArgs: 3,
  description: "Converts a number from one unit of measure to another",
  examples: ['CONVERT(1, "lbm", "kg")', 'CONVERT(68, "F", "C")'],
});
