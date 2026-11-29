/**
 * Reshaping a table, as Microsoft's TOCOL, TOROW, WRAPROWS, WRAPCOLS and EXPAND pages define it.
 * Pure: tables in, a table or the error Excel answers out.
 */

import { CALC_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellArray, CellValue } from "./types";

type TableAnswer = CellArray | SpreadsheetError;

// Excel's sheet: a table past these sizes is #NUM!.
const MAX_ROWS = 1_048_576;
const MAX_COLUMNS = 16_384;
const IGNORE_BLANKS = 1;
const IGNORE_ERRORS = 2;
const IGNORE_BOTH = 3;

const widthOf = (table: CellArray): number => table.reduce((width, row) => Math.max(width, row.length), 0);

/** What TOCOL / TOROW's ignore argument leaves out (truncated), or null for a value outside 0–3. */
export function ignoredCells(ignore: number): { blanks: boolean; errors: boolean } | null {
  const whole = Math.trunc(ignore);
  if (whole < 0 || whole > IGNORE_BOTH) return null;
  return { blanks: whole === IGNORE_BLANKS || whole === IGNORE_BOTH, errors: whole === IGNORE_ERRORS || whole === IGNORE_BOTH };
}

interface PlacedCell {
  value: CellValue;
  row: number;
  col: number;
}

/** The cells of `table` in reading order, row by row or column by column, with where each is. */
function cellsInOrder(table: CellArray, byColumn: boolean): PlacedCell[] {
  const rows = table.map((cells, row) => cells.map((value, col) => ({ value, row, col })));
  if (!byColumn) return rows.flat();
  return Array.from({ length: widthOf(table) }, (_, col) => rows.map((cells, row) => cells[col] ?? { value: "", row, col })).flat();
}

/** Whether the cell at `row`, `col` is blank: a reference's empty cell, never empty text. */
export type BlankAt = (row: number, col: number) => boolean;

/** Whether a table of `rows` × `columns` fits on a sheet. */
export const fitsOnSheet = (rows: number, columns: number): boolean => rows <= MAX_ROWS && columns <= MAX_COLUMNS;

/** TOCOL / TOROW's cells: in order, the ones `ignore` names left out; #CALC! when none is left. */
export function vectorOf(
  table: CellArray,
  ignore: { blanks: boolean; errors: boolean },
  byColumn: boolean,
  isBlankAt: BlankAt = () => false,
): CellValue[] | SpreadsheetError {
  const kept = cellsInOrder(table, byColumn)
    .filter(({ value, row, col }) => !(ignore.blanks && isBlankAt(row, col)) && !(ignore.errors && isSpreadsheetErrorValue(value)))
    .map(({ value }) => value);
  return kept.length === 0 ? CALC_ERROR : kept;
}

/** The cells of a one-row or one-column table, or null for anything wider and taller. */
const vectorCells = (table: CellArray): CellValue[] | null => (table.length === 1 || widthOf(table) <= 1 ? table.flat() : null);

/** WRAPROWS (rows of `count`) / WRAPCOLS (columns of `count`): the vector folded, the last line
 *  padded with `pad`; a count at least the vector's length gives it back as one line, unpadded.
 *  A table that is no vector is #VALUE!, a count below 1 #NUM!. */
export function wrapVector(table: CellArray, count: number, pad: CellValue, byColumn: boolean): TableAnswer {
  const cells = vectorCells(table);
  const size = Math.trunc(count);
  if (cells === null) return VALUE_ERROR;
  if (size < 1) return NUM_ERROR;
  const lineCount = Math.ceil(cells.length / Math.min(size, cells.length));
  const [rows, columns] = byColumn ? [Math.min(size, cells.length), lineCount] : [lineCount, Math.min(size, cells.length)];
  if (!fitsOnSheet(rows, columns)) return NUM_ERROR;
  if (size >= cells.length) return byColumn ? cells.map((cell) => [cell]) : [cells];
  const lines = Array.from({ length: Math.ceil(cells.length / size) }, (_, line) =>
    Array.from({ length: size }, (_, offset) => cells[line * size + offset] ?? pad),
  );
  return byColumn ? Array.from({ length: size }, (_, row) => lines.map((line) => line[row] ?? pad)) : lines;
}

/** EXPAND: `table` grown to `rows` × `columns` (truncated; undefined keeps its size), the new cells
 *  `pad`. Fewer rows or columns than it has is #VALUE!, more than a sheet holds #NUM!. */
export function expandTable(table: CellArray, rows: number | undefined, columns: number | undefined, pad: CellValue): TableAnswer {
  const [height, width] = [table.length, widthOf(table)];
  const [targetRows, targetColumns] = [rows === undefined ? height : Math.trunc(rows), columns === undefined ? width : Math.trunc(columns)];
  if (targetRows < height || targetColumns < width) return VALUE_ERROR;
  if (!fitsOnSheet(targetRows, targetColumns)) return NUM_ERROR;
  return Array.from({ length: targetRows }, (_, row) => Array.from({ length: targetColumns }, (_, col) => table[row]?.[col] ?? pad));
}
