/**
 * A reference to a sheet the workbook lacks, standing alone as an operand of a cell's formula as written: its #REF! is
 * the formula's error whichever side of an operator it stands, as an argument a call always reads is
 * (missingSheetPrecedence.ts). Only that form counts, perhaps in brackets; anything else (an operand inside a call or
 * reached through one, an end of a range, a union, an intersection) keeps the first error in turn.
 */

import { invalidRefError, isFormulaError } from "./formulaError";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { stripOuterParens } from "./outerParens";
import { namesMissingSheet } from "./rangeArguments";
import { isSpreadsheetErrorValue, REF_ERROR } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";

const OPERATORS = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">"]);
const DEPTH_CHANGE: Readonly<Record<string, number>> = { "(": 1, "{": 1, ")": -1, "}": -1 };

interface Split {
  depth: number;
  operands: string[][];
}

/** The split after `token`: an operator outside every bracket and brace starts a new operand. */
function splitAfter(split: Split, token: FormulaToken): Split {
  const change = token.kind === "other" ? (DEPTH_CHANGE[token.text] ?? 0) : 0;
  if (split.depth === 0 && token.kind === "other" && OPERATORS.has(token.text)) split.operands.push([]);
  else split.operands.at(-1)?.push(token.text);
  return { depth: split.depth + change, operands: split.operands };
}

/** The text of each operand of `formula` outside every bracket and brace, a sign or an empty piece between two operators included. */
function topLevelOperands(formula: string): string[] {
  const start: Split = { depth: 0, operands: [[]] };
  return formulaTokens(formula)
    .reduce(splitAfter, start)
    .operands.map((pieces) => pieces.join(""));
}

/** The first operand of the formula `written` that is nothing but a reference on a sheet not among `sheetNames`. Pure. */
export function missingSheetOperand(written: string, sheetNames: readonly string[] | undefined): string | undefined {
  if (sheetNames === undefined || !written.includes("!")) return undefined;
  return topLevelOperands(written)
    .map((operand) => stripOuterParens(operand))
    .find((operand) => namesMissingSheet(operand, sheetNames));
}

const asRefError = (value: CellValue): CellValue => (isSpreadsheetErrorValue(value) ? REF_ERROR : value);

/** The formula's answer, its errors (each one of a table) the #REF! of `missing` when that operand is on a missing sheet. */
export function answeredAheadOfMissingOperand<Answer extends { value: FormulaValue }>(missing: string | undefined, answer: () => Answer): Answer {
  if (missing === undefined) return answer();
  try {
    const answered = answer();
    const { value } = answered;
    return { ...answered, value: Array.isArray(value) ? value.map((row) => row.map(asRefError)) : asRefError(value) };
  } catch (failure) {
    if (isFormulaError(failure)) throw invalidRefError(missing);
    throw failure;
  }
}
