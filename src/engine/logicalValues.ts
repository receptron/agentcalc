/**
 * The logical functions over values already read. An error among them is the answer, as in
 * Excel: `coerceToBoolean` alone reads an error as true, so `IF(1/0,…)` took the true branch.
 * So is text that is no logical value (`IF("hello",…)`, `IF("0",…)` are #VALUE!), where it read as true.
 */

import { coerceToBoolean } from "./coerce-boolean";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** The first error among `values`, if any. */
export const firstError = (values: CellValue[]): SpreadsheetError | undefined => values.find(isSpreadsheetErrorValue);

const LOGICAL_WORD = /^(?:true|false)$/i;

/** Whether `text` reads as a logical value: TRUE / FALSE in any case, exactly so, or empty (a blank cell reads
 *  as empty text). Excel refuses a number's text (`IF("0",…)`) and padded words (`IF(" TRUE ",…)`). */
const isLogicalText = (text: string): boolean => text === "" || LOGICAL_WORD.test(text);

/** A value given directly to AND / OR / XOR, as Excel reads it: text spelling TRUE / FALSE, spaces around
 *  allowed, is that logical value; empty text or only spaces is skipped (`AND("",TRUE)` is TRUE); any other
 *  text is kept, to be refused. */
export function directListValues(value: CellValue): CellValue[] {
  if (typeof value !== "string") return [value];
  const trimmed = value.trim();
  if (trimmed === "") return [];
  return [LOGICAL_WORD.test(trimmed) ? trimmed.toLowerCase() === "true" : value];
}

/** `value` as a logical value: its error, #VALUE! for text that is none, else what it reads as. */
export function logicalOf(value: CellValue | null): boolean | SpreadsheetError {
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "string" && !isLogicalText(value)) return VALUE_ERROR;
  return coerceToBoolean(value);
}

/** A value given where a function reads a flag (NORM.DIST's cumulative, UNIQUE's by_col): nothing (a
 *  blank cell, an argument written empty) is FALSE, a number TRUE unless 0, TRUE or FALSE written as
 *  text as written, an error itself, and any other text #VALUE!, as Excel answers. */
export const flagOf = (value: CellValue | null): boolean | SpreadsheetError => (value === null ? false : logicalOf(value));

/** Each value read as a logical value, or the first that cannot be. */
function logicalsOf(values: CellValue[]): boolean[] | SpreadsheetError {
  const read = values.map(logicalOf);
  return firstError(read) ?? read.filter((logical): logical is boolean => typeof logical === "boolean");
}

const overLogicals =
  (combine: (logicals: boolean[]) => boolean) =>
  (values: CellValue[]): boolean | SpreadsheetError => {
    const logicals = logicalsOf(values);
    return Array.isArray(logicals) ? combine(logicals) : logicals;
  };

/** AND: the first error, else whether every value reads true. */
export const allTrue = overLogicals((logicals) => logicals.every(Boolean));

/** OR: the first error, else whether any value reads true. */
export const anyTrue = overLogicals((logicals) => logicals.some(Boolean));

/** XOR: the first error, else whether an odd number of the values read true. */
export const oddlyTrue = overLogicals((logicals) => logicals.filter(Boolean).length % 2 === 1);

/** NOT: the error, else the opposite of what the value reads as. */
export const negated = (value: CellValue): boolean | SpreadsheetError => {
  const logical = logicalOf(value);
  return typeof logical === "boolean" ? !logical : logical;
};
