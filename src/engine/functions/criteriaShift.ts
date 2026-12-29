/**
 * A computed criteria formula, moved to one record of a database: Excel writes it against the first
 * record and calculates it again for each record, its relative row references moved down.
 */

import { formulaTokens, type FormulaToken } from "../formulaTokens";
import { NAME_CHARACTERS, WORD_CHARACTERS } from "../nameCharacters";
import { bareSheetNameAt } from "../sheetReference";

// A cell reference outside a string: not part of a longer name (`LOG10(`), a number (`1E5`) or a
// `$`-anchored token, and not a function call.
const CELL_REFERENCE = new RegExp(String.raw`(?<![${NAME_CHARACTERS}$])(\$?[A-Za-z]{1,3})(\$?)(\d+)(?![${WORD_CHARACTERS}(])`, "gu");

/** A stretch of a formula, from `start` up to `end`. */
interface Span {
  start: number;
  end: number;
}

/** Whether `token`, starting at `offset`, is read as written: a text literal, a quoted sheet name, or a
 *  bare one before its `!` or opening a 3-D span (`Q1!`, `Q1:Q3!`), however much it looks like a cell. */
const isKeptAsWritten = (token: FormulaToken, formula: string, offset: number): boolean =>
  token.kind === "text" || token.kind === "sheet" || (token.kind === "word" && bareSheetNameAt(formula, offset) === token.text);

/** The stretches of `formula` that hold no reference to move. */
function keptSpans(formula: string): Span[] {
  const cursor = { at: 0 };
  return formulaTokens(formula).flatMap((token) => {
    const start = cursor.at;
    cursor.at += token.text.length;
    return isKeptAsWritten(token, formula, start) ? [{ start, end: cursor.at }] : [];
  });
}

/** Whether the reference at `offset` already names its sheet, or ends a range (`A1:B2`), whose sheet
 *  is the first end's. */
const isQualified = (formula: string, offset: number): boolean => {
  const before = formula[offset - 1];
  return before === "!" || before === ":";
};

/** `formula` with its relative row references moved down `rows` rows. A reference without a sheet
 *  is given `sheetPrefix` (`Data!`), the sheet the formula was written on. String literals, where a
 *  `""` is a quote, and sheet names are left as they are. */
export function shiftRelativeRows(formula: string, rows: number, sheetPrefix: string): string {
  const kept = keptSpans(formula);
  const isKept = (offset: number): boolean => kept.some((span) => offset >= span.start && offset < span.end);
  return formula.replace(CELL_REFERENCE, (match: string, column: string, rowAnchor: string, row: string, offset: number) => {
    if (isKept(offset)) return match;
    const movedRow = rowAnchor === "$" ? row : String(Number(row) + rows);
    const prefix = isQualified(formula, offset) ? "" : sheetPrefix;
    return `${prefix}${column}${rowAnchor}${movedRow}`;
  });
}
