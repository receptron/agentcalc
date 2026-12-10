/** Tests over groups whose last argument may name an option (LEVENE.TEST's centre, ANOVA.TEST's method). */

import { requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { readRanges } from "./hypothesis-tests";
import { rangeNumbers } from "./statistical";
import { isLeftOut, isOneValueArgument } from "./table-args";
import { wordArg } from "./wordArg";

const MIN_GROUPS = 2;

/** A single value (not a reference or an array) giving text or an error names the option, as does
 *  an argument left empty; anything else there is a range, read as every range is. */
function namesWord(args: string[], context: FunctionContext, at: number): boolean {
  if (isLeftOut(args, at)) return true;
  if (!isOneValueArgument(args[at] ?? "")) return false;
  const value = context.evaluateFormula(requiredArg(context, args, at));
  return typeof value === "string" || isSpreadsheetErrorValue(value);
}

/** (range1, range2, …, [word]): the word is a last argument past the second that names one, read
 *  among `words` in any case (#VALUE! otherwise), `fallback` when there is none; the ranges are read
 *  first, numbers only, and the first error cell among them is the answer. */
export const overGroupsWithWord =
  <T extends string>(words: readonly T[], fallback: T, rule: (groups: number[][], word: T) => FormulaValue): FunctionHandler =>
  (args, context) => {
    const last = args.length - 1;
    const named = last >= MIN_GROUPS && namesWord(args, context, last);
    const ranges = readRanges(args, context, named ? last : args.length);
    if (!Array.isArray(ranges)) return ranges;
    const word = named ? wordArg(args, context, last, words, fallback) : fallback;
    return isSpreadsheetErrorValue(word) ? word : rule(ranges.map(rangeNumbers), word);
  };
