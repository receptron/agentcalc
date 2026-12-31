/**
 * Whether a written reference lies on Excel's grid, columns A to XFD and rows 1 to 1048576. Past
 * them a cell-like word is not a reference to Excel but a name. Pure.
 */

import { columnToIndex } from "./parser";

export const EXCEL_ROWS = 1_048_576;
export const EXCEL_COLUMNS = 16_384;

const REFERENCE_PARTS = /^\$?([A-Za-z]*)\$?(\d*)$/;
// A cell with its `$` anchors where a cell takes them; `$` anywhere else is refused.
const A1_CELL = /^\$?([A-Z]{1,3})\$?(\d+)$/i;
// A whole row (`1:3`) or column (`A:B`, `RC:RC`), whatever its letters may name.
const WHOLE_LINES = /(?<![\w$])(?:\$?\d+\s*:\s*\$?\d+|\$?[A-Za-z]+\s*:\s*\$?[A-Za-z]+)(?![\w$])/;

/** Whether a cell, column or row reference (`$B$2`, `XFD`, `1048576`) lies on an Excel sheet. */
export function isOnExcelGrid(reference: string): boolean {
  const [, letters = "", digits = ""] = REFERENCE_PARTS.exec(reference) ?? [];
  if (letters === "" && digits === "") return false;
  const fitsColumn = letters === "" || columnToIndex(letters.toUpperCase()) < EXCEL_COLUMNS;
  return fitsColumn && (digits === "" || rowFits(Number(digits)));
}

/** Whether `word` is an A1-style cell on the grid, its `$` anchors where a cell takes them. */
export function isGridCellWord(word: string): boolean {
  const cell = A1_CELL.exec(word);
  return cell !== null && isOnExcelGrid(`${cell[1] ?? ""}${cell[2] ?? ""}`.toUpperCase());
}

/** Whether formula text writes a whole row or column anywhere, checked on the text whatever its letters may name. */
export const writesWholeLine = (body: string): boolean => WHOLE_LINES.test(body);

/** The corners of an area: rows 1-based, columns 0-based, either order. */
export interface AreaCorners {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

const rowFits = (row: number): boolean => row >= 1 && row <= EXCEL_ROWS;
const columnFits = (col: number): boolean => col >= 0 && col < EXCEL_COLUMNS;

/** Whether every corner of an area lies on Excel's grid; read cell by cell, one past it can span millions of cells. */
export const isAreaOnExcelGrid = ({ startRow, endRow, startCol, endCol }: AreaCorners): boolean =>
  rowFits(startRow) && rowFits(endRow) && columnFits(startCol) && columnFits(endCol);
