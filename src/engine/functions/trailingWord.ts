/** Tests over groups whose last arguments may name an option (LEVENE.TEST's centre, ANOVA.TEST's
 *  method) and ask for the test's detail. */

import { requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { readRanges } from "./hypothesis-tests";
import { rangeNumbers } from "./statistical";
import { isLeftOut } from "./table-args";
import { isSingleValueMatching } from "./testArgs";
import { wordArg } from "./wordArg";

const MIN_GROUPS = 2;

/** A single value giving text or an error names the option, as does an argument left empty; anything
 *  else there is a range, read as every range is. */
const namesWord = (args: string[], context: FunctionContext, at: number): boolean =>
  isLeftOut(args, at) || isSingleValueMatching(args, context, at, (value) => typeof value === "string" || isSpreadsheetErrorValue(value));

/** Whether the last argument is the word: past the second, and naming one. Only that argument is read. */
const lastNamesWord = (args: string[], context: FunctionContext): boolean => args.length - 1 >= MIN_GROUPS && namesWord(args, context, args.length - 1);

/** How many groups (range1, range2, …, [word]) passes, decided before any range is read. */
export const groupCountBeforeWord = (args: string[], context: FunctionContext): number => args.length - (lastNamesWord(args, context) ? 1 : 0);

/** (range1, range2, …, [word]): the word is a last argument past the second that names one, read
 *  among `words` in any case (#VALUE! otherwise), `fallback` when there is none; the ranges are read
 *  first, numbers only, and the first error cell among them is the answer. */
export const overGroupsWithWord =
  <T extends string>(words: readonly T[], fallback: T, rule: (groups: number[][], word: T) => FormulaValue): FunctionHandler =>
  (args, context) => {
    const last = args.length - 1;
    const named = lastNamesWord(args, context);
    const ranges = readRanges(args, context, named ? last : args.length);
    if (!Array.isArray(ranges)) return ranges;
    const word = named ? wordArg(args, context, last, words, fallback) : fallback;
    return isSpreadsheetErrorValue(word) ? word : rule(ranges.map(rangeNumbers), word);
  };

/** (…, [detail]): a last argument past the second that is a single TRUE or FALSE asks for the test's
 *  detail, and the arguments before it are read by the handler `withDetail` makes; any other last
 *  argument is the handler's own. Read as a group, such a logical was empty: #DIV/0!. */
export const withDetailFlag =
  (withDetail: (detail: boolean) => FunctionHandler): FunctionHandler =>
  (args, context) => {
    const last = args.length - 1;
    if (!(last >= MIN_GROUPS && isSingleValueMatching(args, context, last, (value) => typeof value === "boolean"))) return withDetail(false)(args, context);
    return withDetail(context.evaluateFormula(requiredArg(context, args, last)) === true)(args.slice(0, last), context);
  };
