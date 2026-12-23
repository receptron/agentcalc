/** The options the hypothesis tests read after their samples: scipy's alternative, the t-tests'
 *  tails, and the flag that asks for the test's detail. */

import { parseFunctionArgs } from "../expressionText";
import { numberFromCalculated, requiredArg, type FunctionContext, type FunctionDefinition } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { FISHER_ALTERNATIVES, type FisherAlternative } from "./fisher-exact-math";
import { booleanArg, isLeftOut, isOneValueArgument, type Read } from "./table-args";
import { wordArg, wordFrom } from "./wordArg";

export interface TestOptions {
  alternative: FisherAlternative;
  detail: boolean;
}

/** The value of a single value (not a reference or an array) at `at`, or undefined for anything else. */
export const singleValueAt = (args: string[], context: FunctionContext, at: number): FormulaValue | undefined =>
  isOneValueArgument(args[at] ?? "") ? context.evaluateFormula(requiredArg(context, args, at)) : undefined;

/** The alternative at `at` ("two-sided" when left out; read from `alternativeValue` where the caller has calculated it)
 *  and the detail flag after it (FALSE when left out). */
export function testOptions(args: string[], context: FunctionContext, at: number, alternativeValue?: FormulaValue): Read<TestOptions> {
  const alternative =
    alternativeValue === undefined || isLeftOut(args, at)
      ? wordArg(args, context, at, FISHER_ALTERNATIVES, "two-sided")
      : wordFrom(alternativeValue, FISHER_ALTERNATIVES);
  if (isSpreadsheetErrorValue(alternative)) return alternative;
  const detail = booleanArg(args, context, at + 1);
  return isSpreadsheetErrorValue(detail) ? detail : { alternative, detail };
}

/** A t-test's tails at `at`, checked by tailOf once every argument is read: one of scipy's words in
 *  any case, or else a number. */
export function tailsArg(args: string[], context: FunctionContext, at: number): Read<number | FisherAlternative> {
  const arg = requiredArg(context, args, at);
  const value = context.evaluateFormula(arg);
  const word = typeof value === "string" ? FISHER_ALTERNATIVES.find((alternative) => alternative === value.toLowerCase()) : undefined;
  return word ?? numberFromCalculated(arg, value, context);
}

/** Whether a call's text asks for the detail: its argument at `at` (the last when left out) is the literal TRUE.
 *  Such a call is read as a table inside a formula (`INDEX(T.TEST(…, TRUE), 1, 2)`); a whole formula spills
 *  whatever the flag's value. */
const asksDetailAt =
  (at = -1) =>
  (call: string): boolean =>
    parseFunctionArgs(call.slice(call.indexOf("(") + 1, call.lastIndexOf(")")))
      .at(at)
      ?.trim()
      .toUpperCase() === "TRUE";

/** The registration fields of a test whose detail spills. */
export const DETAIL_SPILLS: Pick<FunctionDefinition, "spills" | "answersTableFor"> = { spills: true, answersTableFor: asksDetailAt() };

/** The registration fields of a test whose detail flag is the argument at `at`, an argument after it. */
export const detailSpillsAt = (at: number): Pick<FunctionDefinition, "spills" | "answersTableFor"> => ({ spills: true, answersTableFor: asksDetailAt(at) });
