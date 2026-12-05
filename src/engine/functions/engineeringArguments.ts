/**
 * How the engineering functions read their arguments: a logical value is #VALUE!, as in Excel's
 * engineering functions; text that reads as a number is that number; empty is 0.
 */

import type { FunctionContext } from "../registry";
import { dayFirst, toScalarNumber } from "../numericCoercion";
import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";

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
  const value = argumentValue(arg, context);
  if (typeof value === "boolean" || Array.isArray(value)) return VALUE_ERROR;
  if (value === "") return 0;
  return toScalarNumber(value, dayFirst(context));
}
