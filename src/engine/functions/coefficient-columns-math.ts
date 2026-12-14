/**
 * The layout WAVEDEC writes and WAVEREC reads: one column per coefficient array, the shorter ones padded
 * below with blanks. Pure.
 */

import { isEmptyCell } from "../cellEmpty";
import { holdsNumber } from "../numericCoercion";
import { toNumber } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

/** Arrays side by side as columns, each padded with "" to the longest. */
export function paddedColumns(arrays: readonly (readonly number[])[]): CellValue[][] {
  const rows = arrays.reduce((longest, array) => Math.max(longest, array.length), 0);
  return Array.from({ length: rows }, (_, row) => arrays.map((array) => array[row] ?? ""));
}

/** One column's numbers, the blanks below it dropped; #VALUE! for an empty column, a blank above a number,
 *  or a cell that is not a number; an error cell is that error. */
function columnNumbers(cells: readonly CellValue[]): number[] | SpreadsheetError {
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  const filled = cells.length - cells.toReversed().findIndex((cell) => !isEmptyCell(cell));
  const kept = filled > cells.length ? [] : cells.slice(0, filled);
  return kept.length > 0 && kept.every(holdsNumber) ? kept.map(toNumber) : VALUE_ERROR;
}

/** The arrays a grid holds, one per column, read as columnNumbers reads them; the first failing column answers. */
export function coefficientColumns(grid: readonly (readonly CellValue[])[]): number[][] | SpreadsheetError {
  const width = grid[0]?.length ?? 0;
  const columns = Array.from({ length: width }, (_, column) => columnNumbers(grid.map((row) => row[column] ?? "")));
  const failure = columns.find(isSpreadsheetErrorValue);
  return failure ?? columns.filter((column): column is number[] => !isSpreadsheetErrorValue(column));
}
