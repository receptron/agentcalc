/**
 * A reference to a sheet the workbook lacks, written as an operand of a formula: outside every call's brackets, so an
 * operator always reads it. Its #REF! is the formula's error whichever side it stands, as an argument a call always
 * reads is (missingSheetPrecedence.ts). A reference inside a call is that call's to answer, and an end of a range
 * operator or a piece of a union keeps that operator's own order.
 */

import { invalidRefError, isFormulaError } from "./formulaError";
import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { sheetNameMatching, unquotedSheetName } from "./sheetNames";
import { isSpreadsheetErrorValue, REF_ERROR } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";

const isNamePart = (token: FormulaToken | undefined): boolean => token?.kind === "word" || token?.kind === "number";
const isJoiner = (token: FormulaToken | undefined): boolean => isOther(token, ":") || isOther(token, ",");

/** For each token, whether it stands inside a call's brackets: a `(` after a name or a `)` opens a call, any other a group. */
function insideCalls(tokens: readonly FormulaToken[]): boolean[] {
  const opens: boolean[] = [];
  return tokens.map((token, at) => {
    const inside = opens.includes(true);
    if (isOther(token, "(")) opens.push(tokens[at - 1]?.kind === "word" || isOther(tokens[at - 1], ")"));
    if (isOther(token, ")")) opens.pop();
    return inside;
  });
}

/** The index of the last token of the reference whose cell part starts at `at`: a cell, column or row, perhaps a range of them. */
function referenceEnd(tokens: readonly FormulaToken[], at: number): number {
  const rangeEnd = at + 2;
  const continues = isOther(tokens[at + 1], ":") && isNamePart(tokens[rangeEnd]) && !isOther(tokens[rangeEnd + 1], "!") && !isOther(tokens[rangeEnd + 1], "(");
  return continues ? rangeEnd : at;
}

/** The reference opening at `at` when it names a sheet not among `sheetNames` and is not an end of a range or a union piece. */
function missingReferenceAt(tokens: readonly FormulaToken[], at: number, sheetNames: readonly string[]): string | undefined {
  const sheet = tokens[at];
  if (sheet === undefined || (sheet.kind !== "word" && sheet.kind !== "sheet") || !isOther(tokens[at + 1], "!")) return undefined;
  const cellAt = at + 2;
  if (!isNamePart(tokens[cellAt]) || isJoiner(tokens[at - 1])) return undefined;
  const end = referenceEnd(tokens, cellAt);
  if (isJoiner(tokens[end + 1]) || sheetNameMatching(sheetNames, unquotedSheetName(sheet.text)) !== null) return undefined;
  return tokens
    .slice(at, end + 1)
    .map((token) => token.text)
    .join("");
}

/** The first reference written as an operand of `expr` that names a sheet not among `sheetNames`, if any. Pure. */
export function missingSheetOperand(expr: string, sheetNames: readonly string[] | undefined): string | undefined {
  if (sheetNames === undefined || !expr.includes("!")) return undefined;
  const tokens = formulaTokens(expr).filter((token) => !isWhitespace(token));
  const inside = insideCalls(tokens);
  return tokens.map((_, at) => (inside[at] === true ? undefined : missingReferenceAt(tokens, at, sheetNames))).find((ref) => ref !== undefined);
}

const asRefError = (value: CellValue): CellValue => (isSpreadsheetErrorValue(value) ? REF_ERROR : value);

/** The formula's answer, its errors (each one of a table) the #REF! of `missing` when it names an operand on a missing sheet. */
export function answeredAheadOfMissingOperand(missing: string | undefined, answer: () => FormulaValue): FormulaValue {
  if (missing === undefined) return answer();
  try {
    const value = answer();
    return Array.isArray(value) ? value.map((row) => row.map(asRefError)) : asRefError(value);
  } catch (failure) {
    if (isFormulaError(failure)) throw invalidRefError(missing);
    throw failure;
  }
}
