/**
 * A computed criteria formula, moved to one record of a database: Excel writes it against the first
 * record and calculates it again for each record, its relative row references moved down.
 */

import { NAME_CHARACTERS, WORD_CHARACTERS } from "../nameCharacters";

// A cell reference outside a string: not part of a longer name (`LOG10(`), a number (`1E5`) or a
// `$`-anchored token, and not a function call.
const CELL_REFERENCE = new RegExp(String.raw`(?<![${NAME_CHARACTERS}$])(\$?[A-Za-z]{1,3})(\$?)(\d+)(?![${WORD_CHARACTERS}(])`, "gu");

/** Whether the reference at `offset` already names its sheet, or ends a range (`A1:B2`), whose sheet
 *  is the first end's. */
const isQualified = (code: string, offset: number): boolean => {
  const before = code[offset - 1];
  return before === "!" || before === ":";
};

/** One stretch of formula outside string literals, with each relative row moved by `rows` and each
 *  reference without a sheet given `sheetPrefix`. */
function shiftCode(code: string, rows: number, sheetPrefix: string): string {
  return code.replace(CELL_REFERENCE, (_match, column: string, rowAnchor: string, row: string, offset: number) => {
    const movedRow = rowAnchor === "$" ? row : String(Number(row) + rows);
    const prefix = isQualified(code, offset) ? "" : sheetPrefix;
    return `${prefix}${column}${rowAnchor}${movedRow}`;
  });
}

/** `formula` with its relative row references moved down `rows` rows. A reference without a sheet
 *  is given `sheetPrefix` (`Data!`), the sheet the formula was written on. String literals, where a
 *  `""` is a quote, are left as they are. */
export function shiftRelativeRows(formula: string, rows: number, sheetPrefix: string): string {
  return formula
    .split('"')
    .map((part, index) => (index % 2 === 0 ? shiftCode(part, rows, sheetPrefix) : part))
    .join('"');
}
