/**
 * How the reliability functions read a ratings table (subjects or units in rows, items or raters in
 * columns): numbers listwise (completeRows.ts), labels listwise, or every rating present with a blank as
 * missing. The first error cell is the answer. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { completeRows, firstErrorCell } from "./completeRows";
import { labelOf, type Label } from "./metric-pairs-math";
import type { UnitRatings } from "./rater-agreement-math";

const widthOf = (grid: CellArray): number => grid.reduce((widest, row) => Math.max(widest, row.length), 0);

/** The rows holding a number in every column. */
export function numberRows(grid: CellArray): number[][] | SpreadsheetError {
  const read = completeRows(grid);
  return isSpreadsheetErrorValue(read) ? read : read.rows;
}

const ratingOf = (cell: CellValue | undefined): Label | null => (cell === undefined || cell === "" ? null : labelOf(cell));

/** Each row's ratings across the table's width, a blank (or a missing cell) as null. */
export function unitRatings(grid: CellArray): UnitRatings[] | SpreadsheetError {
  const failed = firstErrorCell(grid);
  if (failed) return failed;
  const width = widthOf(grid);
  return grid.map((row) => Array.from({ length: width }, (_, column) => ratingOf(row[column])));
}

/** The rows with a rating in every column. */
export function labelRows(grid: CellArray): Label[][] | SpreadsheetError {
  const units = unitRatings(grid);
  if (isSpreadsheetErrorValue(units)) return units;
  return units.filter((unit): unit is Label[] => unit.every((rating) => rating !== null));
}

const isCountCell = (cell: CellValue): boolean => cell === "" || typeof cell === "number";

/** A count table: the complete rows, each count a whole number not below 0 (#NUM! otherwise); text or a logical is #VALUE!. */
export function countRows(grid: CellArray): number[][] | SpreadsheetError {
  const failed = firstErrorCell(grid);
  if (failed) return failed;
  if (!grid.flat().every(isCountCell)) return VALUE_ERROR;
  const rows = numberRows(grid);
  if (isSpreadsheetErrorValue(rows)) return rows;
  return rows.flat().every((count) => Number.isInteger(count) && count >= 0) ? rows : NUM_ERROR;
}
