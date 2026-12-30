/**
 * Whether a word is the column of a cell reference whose row is fixed (`A` of `A$1`, `xfd` of `xfd$9`): a reference,
 * not a name followed by `$1`, so no LET, LAMBDA parameter or defined name of that spelling stands for it. Pure.
 */

import { isOnExcelGrid } from "./excelGrid";
import { NAME_CHARACTERS } from "./nameCharacters";

const COLUMN_LETTERS = /^[A-Za-z]{1,3}$/;
const FIXED_ROW = new RegExp(String.raw`^\$(\d+)(?![${NAME_CHARACTERS}$])`, "u");

/** Whether `word`, followed by `after`, is the column of a reference on Excel's grid with a `$` before its row. */
export function isFixedRowColumn(word: string, after: string): boolean {
  const row = FIXED_ROW.exec(after)?.[1];
  return row !== undefined && COLUMN_LETTERS.test(word) && isOnExcelGrid(`${word}${row}`);
}
