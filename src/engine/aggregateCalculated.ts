/**
 * An argument AGGREGATE has already calculated, written back as the value it answered for the function it hands the
 * argument to (functions 1–13), so that function does not calculate it again. Only where reading that value is how
 * the function reads the text: a text that answers no table and calls no function that may answer a reference.
 */

import { calledNames } from "./answersAlike";
import { isBareName, writtenNames } from "./calledText";
import { DRAWS_A_CHART, keptCall } from "./computedRangeReads";
import { blankedLiterals } from "./percentOperator";
import { answersTable, functionRegistry } from "./registry";
import { isUnion } from "./referenceAreas";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import { renderOperand } from "./expressionText";
import type { FormulaValue } from "./types";

// Built-ins that may answer a reference, or pick an argument that is one.
const MAY_ANSWER_REFERENCE: ReadonlySet<string> = new Set([
  "INDEX",
  "OFFSET",
  "INDIRECT",
  "TRIMRANGE",
  "ANCHORARRAY",
  "CHOOSE",
  "IF",
  "IFS",
  "SWITCH",
  "IFERROR",
  "IFNA",
  "LET",
  "LAMBDA",
  "XLOOKUP",
  "TAKE",
  "DROP",
]);

// A range operator, a spill reference or a sheet name may make the text a reference.
const REFERENCE_SIGN = /[:#!]/;

/** Whether a called name is a built-in that answers no reference. */
const answersNoReference = (name: string): boolean =>
  functionRegistry.isBuiltIn(name) && !MAY_ANSWER_REFERENCE.has(name) && functionRegistry.get(name)?.chosenArgument === undefined;

/** Whether `text` reads as the one value it calculates: it calls a function, every one a built-in answering no
 *  reference, answers no table, and is no union, range or sheet-qualified text. */
export function readsAsOneValue(text: string): boolean {
  const written = text.trim();
  const blanked = blankedLiterals(written);
  const names = calledNames(blanked).map((name) => name.toUpperCase());
  if (names.length === 0 || REFERENCE_SIGN.test(blanked) || isUnion(written) || answersTable(written)) return false;
  return names.every(answersNoReference);
}

/** Whether a reading of `text` may be handed on: it names no chart drawer, no name a call may invoke, and calls only
 *  built-ins reading no formula text from cells, since the chart drawn last is the one the sheet shows. */
export const drawsNoChart = (text: string): boolean =>
  writtenNames(text).every((written) => {
    const name = written.name.toUpperCase();
    if (isBareName(written) || name === DRAWS_A_CHART) return false;
    return written.callOpen === -1 || keptCall(name);
  });

/** `value` written as the operand that reads as it: a number, text, logical or error; null for a table or none. */
export function writtenValue(value: FormulaValue | undefined): string | null {
  if (isSpreadsheetErrorValue(value)) return value.code;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return typeof value === "number" || typeof value === "string" ? renderOperand(value) : null;
}
