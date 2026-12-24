/**
 * An argument AGGREGATE has already calculated, written back as the value it answered for the function it hands the
 * argument to (functions 1–13), so that function does not calculate it again. Only where reading that value is how
 * the function reads the text: a text that answers no table and calls no function that may answer a reference.
 */

import { calledNames } from "./answersAlike";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { takesArgumentCount } from "./functionArity";
import { closingBracket } from "./referenceCalls";
import { DRAWS_A_CHART, keptCall } from "./computedRangeReads";
import { blankedLiterals } from "./percentOperator";
import { answersTable, functionRegistry } from "./registry";
import { isUnion } from "./referenceAreas";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import { parseFunctionArgs, renderOperand } from "./expressionText";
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

/** Whether a reading of `text` may stand for the function's own: every name in it is a reference, a logical or a
 *  call of a built-in that picks no argument, answers no reference, reads no formula text from cells and draws no
 *  chart, so calculating it again decides nothing anew and the chart drawn last stays the one the sheet shows. */
export const keepsReading = (text: string): boolean => writtenNames(text).every(keepsReadingOf);

/** Whether a written name is one `keepsReading` permits. */
export function keepsReadingOf(written: WrittenName): boolean {
  const name = written.name.toUpperCase();
  if (isBareName(written)) return false;
  return written.callOpen === -1 || (answersNoReference(name) && keptCall(name) && name !== DRAWS_A_CHART);
}

// Built-ins whose calculation over literals reads no cell, draws no chart and answers any failure as an error value.
const CELL_FREE_CALLS: ReadonlySet<string> = new Set(["IF", "CHOOSE", "IFERROR", "IFNA", "AND", "OR", "NOT", "RAND", "RANDBETWEEN"]);

// A name glued to a letter, digit, dot or dollar before it is read another way (`1B2`, `A.IF(`), so it is no call.
const NAME_START = "(?<![\\p{L}\\p{N}_.$])";
const CELL_FREE_CALL_OPEN = new RegExp(`${NAME_START}(?:${[...CELL_FREE_CALLS].join("|")})\\s*\\(`, "giu");
const LOGICAL_WORD = new RegExp(`${NAME_START}(?:TRUE|FALSE)(?![\\p{L}\\p{N}_.$(])`, "giu");
const BLANKED_TEXT_LITERAL = /"_*"/g;
const LITERAL_PUNCTUATION = /^[\d.,;+\-*/^&=<>%(){}\s]*$/;

/** Whether `blanked` (string literals blanked) is only literals, operators and allowlisted call openings: any other
 *  token (a bracket, a glued name, a sheet or error sign) may be read by the evaluator as a reference or a call. A text
 *  literal stands as a digit, so a name glued to it is no allowlisted opening either. */
const writesOnlyLiteralsAndCalls = (blanked: string): boolean =>
  LITERAL_PUNCTUATION.test(blanked.replace(BLANKED_TEXT_LITERAL, "0").replace(CELL_FREE_CALL_OPEN, "(").replace(LOGICAL_WORD, ""));

/** Whether the call opened at `written` in `text` (`blanked`: its literals blanked) is given an argument count its
 *  registered function takes: one that is not never runs. */
export function takesItsArguments(text: string, blanked: string, written: WrittenName): boolean {
  const definition = functionRegistry.get(written.name.toUpperCase());
  const close = closingBracket(blanked, written.callOpen);
  return (
    definition !== undefined && close > written.callOpen && takesArgumentCount(definition, parseFunctionArgs(text.slice(written.callOpen + 1, close)).length)
  );
}

/** Whether a call written at `written` in `text` is one of `CELL_FREE_CALLS` given an argument count it takes. */
const isCellFreeCall = (text: string, blanked: string, written: WrittenName): boolean =>
  CELL_FREE_CALLS.has(written.name.toUpperCase()) && takesItsArguments(text, blanked, written);

/** Whether calculating `text` has no effect but its value: it is written only with literals, operators and the
 *  choosing, logical or drawing built-ins of `CELL_FREE_CALLS`, each given an argument count it takes. It then reads no
 *  cell, draws no chart and throws nothing, so when it is calculated decides no other cell's answer or diagnostic. */
export function isCellFreeChoice(text: string): boolean {
  const blanked = blankedLiterals(text);
  if (!writesOnlyLiteralsAndCalls(blanked)) return false;
  return writtenNames(text).every(
    (written) => !written.isReference && !isBareName(written) && (written.callOpen === -1 || isCellFreeCall(text, blanked, written)),
  );
}

/** Whether `text` reads as the one value it calculates: it calls a function, its reading may be kept, and it answers
 *  no table and is no union, range or sheet-qualified text. */
export function readsAsOneValue(text: string): boolean {
  const written = text.trim();
  const blanked = blankedLiterals(written);
  if (calledNames(blanked).length === 0 || REFERENCE_SIGN.test(blanked) || isUnion(written) || answersTable(written)) return false;
  return keepsReading(written);
}

/** `value` written as the operand that reads as it: a number, text, logical or error; null for a table or none. */
export function writtenValue(value: FormulaValue | undefined): string | null {
  if (isSpreadsheetErrorValue(value)) return value.code;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return typeof value === "number" || typeof value === "string" ? renderOperand(value) : null;
}
