/** A word chosen from a fixed list (a test's alternative, a centre), read in any case. */

import { requiredArg, type FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { isLeftOut, type Read } from "./table-args";

/** A word argument at `at` among `words`, in any case; left out (or written empty) it is `fallback`,
 *  an error is the answer, and anything else is #VALUE!. */
export function wordArg<T extends string>(args: string[], context: FunctionContext, at: number, words: readonly T[], fallback: T): Read<T> {
  if (isLeftOut(args, at)) return fallback;
  return wordFrom(context.evaluateFormula(requiredArg(context, args, at)), words);
}

/** The word an argument's value names among `words`, in any case: an error is the answer, anything else #VALUE!. */
export function wordFrom<T extends string>(value: FormulaValue, words: readonly T[]): Read<T> {
  if (isSpreadsheetErrorValue(value)) return value;
  return (typeof value === "string" ? words.find((word) => word === value.toLowerCase()) : undefined) ?? VALUE_ERROR;
}
