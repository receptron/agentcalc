/** Tests over groups whose last arguments may name an option (LEVENE.TEST's centre, ANOVA.TEST's
 *  method) and ask for the test's detail. */

import { requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { readRanges } from "./hypothesis-tests";
import { rangeNumbers } from "./statistical";
import { isLeftOut, isOneValueArgument } from "./table-args";
import { wordFrom } from "./wordArg";

const MIN_GROUPS = 2;

/** The last argument as its one read leaves it: left out, one value, or a range the handler reads as every range is. */
export type LastArgument = { readonly kind: "left-out" } | { readonly kind: "value"; readonly value: FormulaValue } | { readonly kind: "range" };

/** A handler handed the last argument its caller already read, so that it is evaluated once. */
export type TrailingHandler = (args: string[], context: FunctionContext, last?: LastArgument) => FormulaValue;

const LEFT_OUT: LastArgument = { kind: "left-out" };
const A_RANGE: LastArgument = { kind: "range" };

const readLast = (args: string[], context: FunctionContext, at: number): LastArgument => {
  if (isLeftOut(args, at)) return LEFT_OUT;
  const arg = requiredArg(context, args, at);
  return isOneValueArgument(arg) ? { kind: "value", value: context.evaluateFormula(arg) } : A_RANGE;
};

/** A single value giving text or an error names the option, as does an argument left empty; anything
 *  else there is a range, read as every range is. */
const namesWord = (last: LastArgument): boolean =>
  last.kind === "left-out" || (last.kind === "value" && (typeof last.value === "string" || isSpreadsheetErrorValue(last.value)));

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
  ): TrailingHandler =>
  (args, context, readAlready) => {
    const at = args.length - 1;
    if (at > maxGroups) return VALUE_ERROR;
    const last = at >= MIN_GROUPS ? (readAlready ?? readLast(args, context, at)) : A_RANGE;
    const named = namesWord(last);
    const groupCount = named ? at : args.length;
    if (groupCount > maxGroups) return VALUE_ERROR;
    const ranges = readRanges(args, context, groupCount);
    if (!Array.isArray(ranges)) return ranges;
    const word = named && last.kind === "value" ? wordFrom(last.value, words) : fallback;
    return isSpreadsheetErrorValue(word) ? word : rule(ranges.map(rangeNumbers), word);
  };

/** (…, [detail]): a last argument past the second that is a single TRUE or FALSE asks for the test's
 *  detail, and the arguments before it are read by the handler `withDetail` makes; any other last
 *  argument is the handler's own, handed to it as read. Read as a group, such a logical was empty: #DIV/0!. */
export const withDetailFlag =
  (withDetail: (detail: boolean) => TrailingHandler): FunctionHandler =>
  (args, context) => {
    const at = args.length - 1;
    if (at < MIN_GROUPS) return withDetail(false)(args, context);
    const last = readLast(args, context, at);
    if (last.kind === "value" && typeof last.value === "boolean") return withDetail(last.value)(args.slice(0, at), context);
    return withDetail(false)(args, context, last);
  };
