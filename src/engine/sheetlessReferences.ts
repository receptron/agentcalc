/**
 * A defined name's references written without a sheet, put on the sheet holding the name: Excel's Name Manager
 * qualifies `=B1` with the sheet it is defined on, so the name reads the same cells from every sheet. Pure.
 */

import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { isOnExcelGrid } from "./excelGrid";
import { quotedSheetName } from "./sheetNameQuoting";

const CELL = /^\$?[A-Za-z]{1,3}\$?\d+$/;
const COLUMN = /^\$?[A-Za-z]{1,3}$/;
const ROW = /^\$?\d+$/;

/** The index of the next token from `from` that is not whitespace, in `step`'s direction; -1 past either end. */
function nextSolid(tokens: readonly FormulaToken[], from: number, step: number): number {
  const at = { index: from };
  while (at.index >= 0 && at.index < tokens.length && isWhitespace(tokens[at.index] ?? { text: "" })) at.index += step;
  return at.index >= 0 && at.index < tokens.length ? at.index : -1;
}

const textAt = (tokens: readonly FormulaToken[], index: number): string => tokens[index]?.text ?? "";

/** Whether the token at `index`, a `:` and the token past it spell a column or row range (`A:C`, `$1 : $3`). */
function startsLineRange(tokens: readonly FormulaToken[], index: number, line: RegExp): boolean {
  const reference = (text: string): boolean => line.test(text) && isOnExcelGrid(text);
  const colon = nextSolid(tokens, index + 1, 1);
  return reference(textAt(tokens, index)) && isOther(tokens[colon], ":") && reference(textAt(tokens, nextSolid(tokens, colon + 1, 1)));
}

/** Whether a reference starts at `index` that names no sheet: not after `!` or a range's `:`, and not a call (`LOG10(`). */
function startsSheetlessReference(tokens: readonly FormulaToken[], index: number): boolean {
  const token = tokens[index];
  if (token === undefined || token.kind === "text" || token.kind === "sheet") return false;
  const before = tokens[nextSolid(tokens, index - 1, -1)];
  if (isOther(before, "!") || isOther(before, ":") || isOther(tokens[nextSolid(tokens, index + 1, 1)], "(")) return false;
  const isCell = token.kind === "word" && CELL.test(token.text) && isOnExcelGrid(token.text);
  return isCell || startsLineRange(tokens, index, COLUMN) || startsLineRange(tokens, index, ROW);
}

/** `body` with each reference that names no sheet put on `sheetName`. */
export function withSheetOnReferences(body: string, sheetName: string): string {
  const tokens = formulaTokens(body);
  const prefix = `${quotedSheetName(sheetName)}!`;
  return tokens.map((token, index) => (startsSheetlessReference(tokens, index) ? prefix + token.text : token.text)).join("");
}
