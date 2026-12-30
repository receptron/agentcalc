/**
 * Whether a word starting in a formula is a cell reference whose row is fixed (`A$1`, `xfd$9`): a reference, not a name
 * followed by `$1`, so no LET, LAMBDA parameter or defined name spelled as its column stands for it. Read as the
 * formula's tokens read a word (`$`, `\` and `.` continue one), so only a whole word spelled as such a cell counts. Pure.
 */

import { isOnExcelGrid } from "./excelGrid";
import { matchAt, WORD } from "./formulaTokens";
import { characterBefore, NAME_CHARACTERS } from "./nameCharacters";

const FIXED_ROW_CELL = /^([A-Za-z]{1,3})\$(\d+)(\.?)$/;
const CONTINUES_WORD = new RegExp(String.raw`^[${NAME_CHARACTERS}$\\]$`, "u");
// A word's last dot is the trim operator's when only spaces stand between it and the colon (`A$1. :A9`).
const TRIM_COLON = /^ *:/;

/** Whether the whole word starting at `at` in `text` is a cell on Excel's grid with `$` before its row, a trim
 *  operator's dot after it allowed. */
export function isFixedRowCellAt(text: string, at: number): boolean {
  if (CONTINUES_WORD.test(characterBefore(text, at))) return false;
  const word = matchAt(WORD, text, at) ?? "";
  const [, column = "", row = "", dot = ""] = FIXED_ROW_CELL.exec(word) ?? [];
  if (column === "" || (dot !== "" && !TRIM_COLON.test(text.slice(at + word.length)))) return false;
  return isOnExcelGrid(`${column}${row}`);
}

/** Whether the run starting at `at` in `text` is the column of a fixed-row cell, `$` before it allowed (`A$1`, `$A$1`):
 *  a reference's column, never a name. */
export function isFixedRowColumnAt(text: string, at: number): boolean {
  if (characterBefore(text, at) !== "$") return isFixedRowCellAt(text, at);
  return !CONTINUES_WORD.test(characterBefore(text, at - 1)) && isFixedRowCellAt(text.slice(at), 0);
}

/** The runs a global `pattern` finds in `text`, but those starting a fixed-row cell's column. */
export const runsOutsideFixedRowCells = (pattern: RegExp, text: string): string[] =>
  [...text.matchAll(pattern)].filter(({ index }) => !isFixedRowColumnAt(text, index)).map(([run]) => run);
