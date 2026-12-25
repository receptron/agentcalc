/**
 * How the reliability functions read a ratings table (subjects or units in rows, items or raters in
 * columns): numbers listwise (completeRows.ts), labels listwise, or every rating present with a blank as
 * missing. The first error cell is the answer. A table too large to lay out is read as its stored cells (cellBlock.ts):
 * its units keep only their ratings, and a complete row (numbers, counts or labels) in it is past the layout cap;
 * KRIPPENDORFF.ALPHA reads units, not complete rows, so it has no such cap. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import type { CellArray, CellValue } from "../types";
import { blockCompleteRows, blockFirstError, blockKeptCells, isSparse, type CellBlock } from "./cellBlock";
import { isTooLargeToLayOut } from "./completeRows";
import { labelOf, type Label } from "./metric-pairs-math";
import type { UnitRatings } from "./rater-agreement-math";

const widthOf = (grid: CellArray): number => grid.reduce((widest, row) => Math.max(widest, row.length), 0);

/** The rows holding a number in every column. */
export function numberRows(block: CellBlock): number[][] | SpreadsheetError {
  const read = blockCompleteRows(block);
  return isSpreadsheetErrorValue(read) ? read : read.rows;
}

const ratingOf = (cell: CellValue | undefined): Label | null => (cell === undefined || cell === "" ? null : labelOf(cell));

/** Each row's ratings across the table's width, a blank (or a missing cell) as null. */
export function unitRatings(block: CellBlock): UnitRatings[] | SpreadsheetError {
  const failed = blockFirstError(block);
  if (failed) return failed;
  if (isSparse(block)) return storedRatings(block);
  const width = widthOf(block);
  return block.map((row) => Array.from({ length: width }, (_, column) => ratingOf(row[column])));
}

/** The ratings each stored row holds, in column order: a unit's blank places add nothing to an agreement. */
function storedRatings({ places, values, columns }: SparseGrid): Label[][] {
  const byRow = new Map<number, Label[]>();
  places.forEach((place, at) => {
    const rating = ratingOf(values[at]);
    if (rating === null) return;
    const row = Math.floor(place / columns);
    const ratings = byRow.get(row) ?? [];
    ratings.push(rating);
    byRow.set(row, ratings);
  });
  return [...byRow.values()];
}

/** The rows with a rating in every column. */
export function labelRows(block: CellBlock): Label[][] | SpreadsheetError {
  const units = unitRatings(block);
  if (isSpreadsheetErrorValue(units)) return units;
  const width = isSparse(block) ? block.columns : widthOf(block);
  const complete = units.filter((unit): unit is Label[] => unit.length === width && unit.every((rating) => rating !== null));
  return complete.length > 0 && isSparse(block) && isTooLargeToLayOut(block.size / block.columns, width) ? NUM_ERROR : complete;
}

const isCountCell = (cell: CellValue): boolean => cell === "" || typeof cell === "number";

/** A count table: the complete rows, each count a whole number not below 0 (#NUM! otherwise); text or a logical is #VALUE!. */
export function countRows(block: CellBlock): number[][] | SpreadsheetError {
  const failed = blockFirstError(block);
  if (failed) return failed;
  if (!blockKeptCells(block).every(isCountCell)) return VALUE_ERROR;
  const rows = numberRows(block);
  if (isSpreadsheetErrorValue(rows)) return rows;
  return rows.flat().every((count) => Number.isInteger(count) && count >= 0) ? rows : NUM_ERROR;
}
