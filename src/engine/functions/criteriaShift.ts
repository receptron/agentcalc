/**
 * A computed criteria formula, moved to one record of a database: Excel writes it against the first
 * record and calculates it again for each record, its relative row references moved down.
 */

import { NAME_CHARACTERS, WORD_CHARACTERS } from "../nameCharacters";
import { bareSheetNameAt } from "../sheetReference";
import { endOfApostrophes, endOfExcelLiteral } from "../stringLiterals";

// A cell reference outside a string: not part of a longer name (`LOG10(`), a number (`1E5`) or a
// `$`-anchored token, and not a function call.
const CELL_REFERENCE = new RegExp(String.raw`(?<![${NAME_CHARACTERS}$])(\$?[A-Za-z]{1,3})(\$?)(\d+)(?![${WORD_CHARACTERS}(])`, "gu");

const QUOTE = '"';
const APOSTROPHE = "'";
const SHEET_END = "!";

/** A piece of a formula: one kept as written, or code whose references move. */
interface FormulaPiece {
  kept: boolean;
  end: number;
}

/** A bare sheet name starting at `start`, or null. One opening a 3-D span (`Q1:Q3!`) is a cell instead
 *  where it already follows a sheet or a range's `:` (`Plain!A1:Plain!A2`, `A1:B1:Plain!C1`). */
function bareSheetNameEnd(formula: string, start: number): number | null {
  const name = bareSheetNameAt(formula, start);
  if (name === null) return null;
  const end = start + name.length;
  const opensSpan = formula[end] !== SHEET_END;
  return opensSpan && [SHEET_END, ":"].includes(formula[start - 1] ?? "") ? null : end;
}

/** The piece starting at `start`: quoted text, a quoted sheet name before its `!` and a bare sheet name
 *  are kept. Any other `'`, such as a table column's escape (`T[Q'#1]`), is code. */
function pieceAt(formula: string, start: number): FormulaPiece {
  const char = formula[start] ?? "";
  if (char === QUOTE) return { kept: true, end: endOfExcelLiteral(formula, start) };
  const quotedEnd = char === APOSTROPHE ? endOfApostrophes(formula, start) : -1;
  if (formula[quotedEnd] === SHEET_END) return { kept: true, end: quotedEnd };
  const nameEnd = bareSheetNameEnd(formula, start);
  return nameEnd === null ? { kept: false, end: start + 1 } : { kept: true, end: nameEnd };
}

/** Whether the reference at `offset` already names its sheet, or ends a range (`A1:B2`), whose sheet
 *  is the first end's. */
const isQualified = (formula: string, offset: number): boolean => {
  const before = formula[offset - 1];
  return before === SHEET_END || before === ":";
};

/** Whether each offset of `formula` is kept as written. */
function keptOffsets(formula: string): boolean[] {
  const kept = new Array<boolean>(formula.length).fill(false);
  const cursor = { at: 0 };
  while (cursor.at < formula.length) {
    const piece = pieceAt(formula, cursor.at);
    kept.fill(piece.kept, cursor.at, piece.end);
    cursor.at = piece.end;
  }
  return kept;
}

/** `formula` with its relative row references moved down `rows` rows. A reference without a sheet
 *  is given `sheetPrefix` (`Data!`), the sheet the formula was written on. String literals, where a
 *  `""` is a quote, and sheet names are left as they are. */
export function shiftRelativeRows(formula: string, rows: number, sheetPrefix: string): string {
  const kept = keptOffsets(formula);
  return formula.replace(CELL_REFERENCE, (match: string, column: string, rowAnchor: string, row: string, offset: number) => {
    if (kept[offset] === true) return match;
    const movedRow = rowAnchor === "$" ? row : String(Number(row) + rows);
    const prefix = isQualified(formula, offset) ? "" : sheetPrefix;
    return `${prefix}${column}${rowAnchor}${movedRow}`;
  });
}
