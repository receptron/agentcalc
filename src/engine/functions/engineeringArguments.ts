/**
 * How the engineering functions read their arguments: a logical value is #VALUE!, as in Excel's
 * engineering functions; text that reads as a number is that number; empty is 0, except as DEC2X's
 * number (`decimalNumber`). The BIT functions read theirs as Excel's built-in functions do instead
 * (`ordinaryNumber`).
 */

import type { FunctionContext } from "../registry";
import { dayFirst, toScalarNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { engineeringNumber } from "./engineeringNumber";

export type Read<T> = T | SpreadsheetError;

export const isLeftOut = (arg: string | undefined): arg is undefined => arg === undefined || arg.trim() === "";

/** An argument's value; a blank cell is empty text. */
export function argumentValue(arg: string, context: FunctionContext): FormulaValue {
  return context.isBlankReference?.(arg) === true ? "" : context.evaluateFormula(arg);
}

/** A number as these functions read one: a logical value is #VALUE!, as in Excel's engineering
 *  functions; text that reads as a number is that number; empty is 0. */
export function strictNumber(arg: string, context: FunctionContext): Read<number> {
  if (isLeftOut(arg)) return 0;
  return engineeringNumber(argumentValue(arg, context), "zero", dayFirst(context));
}

/** DEC2X's number, as `strictNumber` reads one except that empty text is #VALUE! (`DEC2BIN("")`); a blank cell reads as 0. */
export function decimalNumber(arg: string, context: FunctionContext): Read<number> {
  return engineeringNumber(context.evaluateFormula(arg), "refused", dayFirst(context));
}

/** A number as Excel's built-in functions read one, the BIT functions among them: a logical is 1 or 0,
 *  empty text is #VALUE!, a blank cell or a left-out argument is 0, text that reads as a number is it. */
export function ordinaryNumber(arg: string, context: FunctionContext): Read<number> {
  if (isLeftOut(arg) || context.isBlankReference?.(arg) === true) return 0;
  const value = context.evaluateFormula(arg);
  return Array.isArray(value) ? VALUE_ERROR : toScalarNumber(value, dayFirst(context));
}

/** Two arguments as Excel's two-argument engineering functions take them, the second's failure ahead of the
 *  first's (`DEC2BIN(1/0,0)` is places' #NUM!); else both values in argument order. */
export function secondFailureFirst<A, B>(first: Read<A>, second: Read<B>): Read<[A, B]> {
  if (isSpreadsheetErrorValue(second)) return second;
  return isSpreadsheetErrorValue(first) ? first : [first, second];
}
