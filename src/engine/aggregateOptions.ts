/**
 * AGGREGATE's numbers apart from the sheet (Microsoft's AGGREGATE page): which function
 * function_num names — 1–13 take references, 14–19 an array and k — and what options leaves out:
 * 0–3 nested SUBTOTAL and AGGREGATE cells, 2, 3, 6 and 7 error values, the odd ones hidden rows.
 */

import { formulaTokens, isOther, isWhitespace } from "./formulaTokens";

const FUNCTIONS_BY_NUMBER: Readonly<Record<number, string>> = {
  1: "AVERAGE",
  2: "COUNT",
  3: "COUNTA",
  4: "MAX",
  5: "MIN",
  6: "PRODUCT",
  7: "STDEV.S",
  8: "STDEV.P",
  9: "SUM",
  10: "VAR.S",
  11: "VAR.P",
  12: "MEDIAN",
  13: "MODE.SNGL",
  14: "LARGE",
  15: "SMALL",
  16: "PERCENTILE.INC",
  17: "QUARTILE.INC",
  18: "PERCENTILE.EXC",
  19: "QUARTILE.EXC",
};
const FIRST_ARRAY_FORM = 14;
const LAST_OPTION = 7;
const LAST_NESTED_OPTION = 3;
const ERROR_OPTIONS: ReadonlySet<number> = new Set([2, 3, 6, 7]);
const HIDDEN_ROW_OPTIONS: ReadonlySet<number> = new Set([1, 3, 5, 7]);

/** The function function_num names (truncated), or null for any other number. */
export const aggregateFunctionName = (functionNumber: number): string | null => FUNCTIONS_BY_NUMBER[Math.trunc(functionNumber)] ?? null;

/** Whether function_num takes an array and k (LARGE … QUARTILE.EXC) rather than references. */
export const takesArrayAndK = (functionNumber: number): boolean => Math.trunc(functionNumber) >= FIRST_ARRAY_FORM;

export interface AggregateOptions {
  skipNested: boolean;
  skipErrors: boolean;
  skipHidden: boolean;
}

/** What an options number (truncated) leaves out, or null for a number outside 0–7. */
export function aggregateOptions(options: number): AggregateOptions | null {
  const whole = Math.trunc(options);
  if (whole < 0 || whole > LAST_OPTION) return null;
  return { skipNested: whole <= LAST_NESTED_OPTION, skipErrors: ERROR_OPTIONS.has(whole), skipHidden: HIDDEN_ROW_OPTIONS.has(whole) };
}

const NESTED_TOTAL_NAME = /^(?:_xlfn\.)?(?:SUBTOTAL|AGGREGATE)$/i;

/** Whether a cell's formula (null for none) calls SUBTOTAL or AGGREGATE anywhere, a branch never taken
 *  included, as Excel tells the nested totals SUBTOTAL and options 0–3 leave out; quoted text never counts. */
export function holdsNestedTotal(formula: string | null): boolean {
  if (formula === null) return false;
  const tokens = formulaTokens(formula).filter((token) => !isWhitespace(token));
  return tokens.some((token, index) => token.kind === "word" && NESTED_TOTAL_NAME.test(token.text) && isOther(tokens[index + 1], "("));
}
