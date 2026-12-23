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
import { isSpreadsheetErrorValue, REF_ERROR, SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";

const OPERATORS = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">"]);
const DEPTH_CHANGE: Readonly<Record<string, number>> = { "(": 1, "{": 1, ")": -1, "}": -1 };

interface Operand {
  readonly pieces: string[];
  /** Whether it starts the formula or follows a whole value, signs passed over, so no other operator binds it. */
  readonly afterValue: boolean;
}

interface Split {
  readonly depth: number;
  readonly operands: Operand[];
  readonly last: FormulaToken | undefined;
}

const VALUE_KINDS = new Set(["word", "number", "text", "error"]);
const VALUE_CLOSERS = new Set([")", "}", "%"]);

/** Whether `token` can end a whole value: a name, number, text, error, closing bracket or percent. */
const endsValue = (token: FormulaToken | undefined): boolean => token !== undefined && (VALUE_KINDS.has(token.kind) || VALUE_CLOSERS.has(token.text));

/** The operand an operator after `split` starts. */
function nextOperand(split: Split): Operand {
  const current = split.operands.at(-1);
  const onlySigns = current !== undefined && current.pieces.join("").trim() === "";
  return { pieces: [], afterValue: endsValue(split.last) || (onlySigns && current.afterValue) };
}

/** The split after `token`: an operator outside every bracket and brace starts a new operand. */
function splitAfter(split: Split, token: FormulaToken): Split {
  const change = token.kind === "other" ? (DEPTH_CHANGE[token.text] ?? 0) : 0;
  if (split.depth === 0 && token.kind === "other" && OPERATORS.has(token.text)) split.operands.push(nextOperand(split));
  else split.operands.at(-1)?.pieces.push(token.text);
  const last = token.text.trim() === "" ? split.last : token;
  return { depth: split.depth + change, operands: split.operands, last };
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
  const tokens = formulaTokens(written, SPREADSHEET_ERRORS);
  if (tokens.some(holdsBracket)) return undefined;
  const start: Split = { depth: 0, operands: [{ pieces: [], afterValue: true }], last: undefined };
  return tokens
    .reduce(splitAfter, start)
    .operands.map((operand) => (operand.afterValue ? missingReferenceAlone(operand.pieces.join(""), sheetNames) : undefined))
    .find((reference) => reference !== undefined);
}

/** Whether `token` holds a `[`: a structured reference, or another workbook's name quoted or not. */
const holdsBracket = (token: FormulaToken): boolean => (token.kind === "other" || token.kind === "sheet") && token.text.includes("[");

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
