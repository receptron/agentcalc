/** A word chosen from a fixed list (a test's alternative, a centre), read in any case. */

import { requiredArg, type FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import { isLeftOut, type Read } from "./table-args";

/** A word argument at `at` among `words`, in any case; left out (or written empty) it is `fallback`,
 *  an error is the answer, and anything else is #VALUE!. */
export function wordArg<T extends string>(args: string[], context: FunctionContext, at: number, words: readonly T[], fallback: T): Read<T> {
  if (isLeftOut(args, at)) return fallback;
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (isSpreadsheetErrorValue(value)) return value;
  return (typeof value === "string" ? words.find((word) => word === value.toLowerCase()) : undefined) ?? VALUE_ERROR;
}
