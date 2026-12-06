/**
 * Whether a written reference lies on Excel's grid, columns A to XFD and rows 1 to 1048576. Past
 * them a cell-like word is not a reference to Excel but a name. Pure.
 */

import { columnToIndex } from "./parser";

export const EXCEL_ROWS = 1_048_576;
export const EXCEL_COLUMNS = 16_384;

const REFERENCE_PARTS = /^\$?([A-Za-z]*)\$?(\d*)$/;

/** Whether a cell, column or row reference (`$B$2`, `XFD`, `1048576`) lies on an Excel sheet. */
export function isOnExcelGrid(reference: string): boolean {
  const [, letters = "", digits = ""] = REFERENCE_PARTS.exec(reference) ?? [];
  if (letters === "" && digits === "") return false;
  const fitsColumn = letters === "" || columnToIndex(letters.toUpperCase()) < EXCEL_COLUMNS;
  return fitsColumn && (digits === "" || rowFits(Number(digits)));
}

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
