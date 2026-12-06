/**
 * A formula's value when it is a table rather than one value: rows of cells. A function returns
 * one, the calculator spills it from the formula's cell, and wherever a single value is needed it
 * stands for its only cell or is #VALUE!.
 */

import { EXCEL_COLUMNS, EXCEL_ROWS, isAreaOnExcelGrid } from "./excelGrid";
import { parseRangeBounds } from "./formulaRefs";
import { NA_ERROR, VALUE_ERROR } from "./spreadsheet-errors";
import type { CellArray, CellValue, FormulaValue } from "./types";

/** Excel's grid: 1,048,576 rows by 16,384 columns. A table that would spill past it is #SPILL!, and
 *  a function building one from numbers it is given (SEQUENCE, MUNIT) refuses a size past it. */
export const MAX_TABLE_ROWS = EXCEL_ROWS;
export const MAX_TABLE_COLUMNS = EXCEL_COLUMNS;
export const MAX_TABLE_CELLS = 1_048_576;

export const fitsInSheet = (rows: number, columns: number): boolean =>
  rows <= MAX_TABLE_ROWS && columns <= MAX_TABLE_COLUMNS && rows * columns <= MAX_TABLE_CELLS;

export const isCellArray = (value: unknown): value is CellArray => Array.isArray(value);

/** `value` as the calculator holds it: an array with no cells is #VALUE!, a 1×1 array its only
 *  cell, and the short rows of a ragged one are filled with #N/A, as Excel fills them. */
export function normalizedValue(value: FormulaValue): FormulaValue {
  if (!isCellArray(value)) return value;
  const width = value.reduce((widest, row) => Math.max(widest, row.length), 0);
  if (width === 0) return VALUE_ERROR;
  const [firstRow] = value;
  if (value.length === 1 && firstRow?.length === 1) return firstRow[0] ?? VALUE_ERROR;
  return value.map((row) => (row.length === width ? row : [...row, ...Array.from({ length: width - row.length }, () => NA_ERROR)]));
}

/** The one value `value` stands for where a single value is needed: its only cell, or #VALUE!
 *  for an array of more than one. */
export function scalarOf(value: FormulaValue): CellValue {
  const normalized = normalizedValue(value);
  return isCellArray(normalized) ? VALUE_ERROR : normalized;
}

/** Every cell of `value` in reading order; a single value is one cell. */
export const cellsOf = (value: FormulaValue): CellValue[] => (isCellArray(value) ? value.flat() : [value]);

/** A range's cells as `=A1:B3` answers them, in rows, from one read of the range with `readRaw`
 *  (each cell as `=A1` reads it, a blank as 0). Null for a range not written cell to cell, or one
 *  `readRaw` finds nothing in (a sheet that does not exist). */
export function rowsOfRange(range: string, readRaw: (range: string) => CellValue[]): CellValue[][] | null {
  const bounds = parseRangeBounds(range);
  if (!bounds || !isAreaOnExcelGrid(bounds)) return null;
  const width = Math.abs(bounds.endCol - bounds.startCol) + 1;
  const cells = readRaw(range);
  if (cells.length === 0) return null;
  return Array.from({ length: Math.ceil(cells.length / width) }, (_, row) => cells.slice(row * width, (row + 1) * width));
}
