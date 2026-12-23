/**
 * A reference to a sheet the workbook lacks, standing alone as an operand of a cell's formula as written: its #REF! is
 * the formula's error whichever side of an operator it stands, as an argument a call always reads is
 * (missingSheetPrecedence.ts). Only that form counts, perhaps in brackets: one sheet named once, a cell, range, column
 * or row on the grid, written without spaces. Anything else keeps the first error in turn.
 */

import { invalidRefError, isFormulaError } from "./formulaError";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { isOnExcelGrid } from "./excelGrid";
import { sheetNameMatching, unquotedSheetName } from "./sheetNames";
import { UNQUOTED_SHEET_NAME } from "./sheetReference";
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

// A reference as Excel writes one: one sheet named once, then a cell, a range of cells, columns or rows, no spaces.
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
const AREA = String.raw`${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+`;
// A quoted name holding `[` names another workbook, and one holding `:` a span of sheets.
const SHEET = String.raw`'(?:[^':[\]]|'')+'|${UNQUOTED_SHEET_NAME}`;
const ALONE = new RegExp(String.raw`^([\s(]*)((${SHEET})!(${AREA}))([\s)]*)$`, "u");

const count = (text: string, char: string): number => text.split(char).length - 1;

/** The reference `operand` is, in balanced brackets, when it names a sheet not among `sheetNames` and lies on the grid. */
function missingReferenceAlone(operand: string, sheetNames: readonly string[]): string | undefined {
  const [, opening = "", reference, sheet = "", area = "", closing = ""] = ALONE.exec(operand) ?? [];
  if (reference === undefined || count(opening, "(") !== count(closing, ")")) return undefined;
  const onGrid = area.split(":").every((part) => isOnExcelGrid(part.replaceAll("$", "")));
  return onGrid && sheetNameMatching(sheetNames, unquotedSheetName(sheet)) === null ? reference : undefined;
}

/** The first operand of the formula `written` that is nothing but a reference on a sheet not among `sheetNames`; none
 *  where a structured reference's brackets could hold operator text. Pure. */
export function missingSheetOperand(written: string, sheetNames: readonly string[] | undefined): string | undefined {
  if (sheetNames === undefined || !written.includes("!")) return undefined;
  const tokens = formulaTokens(written);
  if (tokens.some((token) => token.kind === "other" && token.text === "[")) return undefined;
  const start: Split = { depth: 0, operands: [[]] };
  const operands = tokens.reduce(splitAfter, start).operands.map((pieces) => pieces.join(""));
  const ends = rangeEnds(operands);
  return operands
    .map((operand, at) => (ends[at] === true ? undefined : missingReferenceAlone(operand, sheetNames)))
    .find((reference) => reference !== undefined);
}

/** For each operand, whether it ends a range: the last operand before it with text, its signs passed over, ends in `:`. */
function rangeEnds(operands: readonly string[]): boolean[] {
  const ends: boolean[] = [];
  operands.forEach((_, at) => {
    const before = operands[at - 1]?.trim();
    ends.push(before === undefined ? false : before === "" ? (ends[at - 1] ?? false) : before.endsWith(":"));
  });
  return ends;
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
