/** Tests over groups whose last arguments may name an option (LEVENE.TEST's centre, ANOVA.TEST's
 *  method) and ask for the test's detail. */

import { requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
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

/** (range1, range2, …, [word]): the word is a last argument past the second that names one, read
 *  among `words` in any case (#VALUE! otherwise), `fallback` when there is none; more groups than
 *  `maxGroups` is #VALUE!, from that same decision and before the handler reads any range (or the last
 *  argument, where every argument but it is already too many); the ranges are read
 *  first, numbers only, and the first error cell among them is the answer. */
export const overGroupsWithWord =
  <T extends string>(
    words: readonly T[],
    fallback: T,
    rule: (groups: number[][], word: T) => FormulaValue,
    maxGroups = Number.POSITIVE_INFINITY,
  ): FunctionHandler =>
  (args, context) => {
    const last = args.length - 1;
    if (last > maxGroups) return VALUE_ERROR;
    const named = last >= MIN_GROUPS && namesWord(args, context, last);
    const groupCount = named ? last : args.length;
    if (groupCount > maxGroups) return VALUE_ERROR;
    const ranges = readRanges(args, context, groupCount);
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
