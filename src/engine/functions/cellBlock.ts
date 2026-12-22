/**
 * A table argument as it was read: laid out row by row, or, for a reference reaching past the sheet, kept as its
 * stored cells (sparseCells.ts) so a block of billions of blank places is never built. The listwise readers ask
 * it for its first error cell, its height, one row, and its complete numeric rows (completeRows.ts). Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import type { CellArray, CellValue } from "../types";
import { completeRows, firstErrorCell, isTooLargeToLayOut, type CompleteRows } from "./completeRows";

export type CellBlock = CellArray | SparseGrid;

const isSparse = (block: CellBlock): block is SparseGrid => !Array.isArray(block);

/** How many rows a sparse block has. */
const sparseHeight = ({ size, columns }: SparseGrid): number => (columns === 0 ? 0 : size / columns);

/** The block's first error cell in reading order. */
export const blockFirstError = (block: CellBlock): SpreadsheetError | undefined =>
  isSparse(block) ? block.values.find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell)) : firstErrorCell(block);

export const blockHeight = (block: CellBlock): number => (isSparse(block) ? sparseHeight(block) : block.length);

/** The cells of row `row`, a place no cell is kept at blank (""). */
export function blockRow(block: CellBlock, row: number): CellValue[] {
  if (!isSparse(block)) return block[row] ?? [];
  const cells = Array.from({ length: block.columns }, (): CellValue => "");
  const start = row * block.columns;
  block.places.forEach((place, at) => {
    if (place >= start && place < start + block.columns) cells[place - start] = block.values[at] ?? "";
  });
  return cells;
}

/** The numbers each row below the first `skipped` holds, in column order, keyed by row in ascending order. */
function numbersByRow({ places, values, columns }: SparseGrid, skipped: number): Map<number, number[]> {
  const byRow = new Map<number, number[]>();
  places.forEach((place, at) => {
    const row = Math.floor(place / columns) - skipped;
    const cell = values[at];
    if (row < 0 || typeof cell !== "number") return;
    const numbers = byRow.get(row) ?? [];
    numbers.push(cell);
    byRow.set(row, numbers);
  });
  return byRow;
}

/** completeRows of a sparse block below its first `skipped` rows: a row is kept only when every one of its
 *  places holds a kept number, so the blank places past the sheet keep none. A block too large to lay out answers
 *  only when no row is complete: its kept rows would carry its width into fits the dense read never reached. */
function sparseCompleteRows(block: SparseGrid, skipped: number): CompleteRows | SpreadsheetError {
  const failed = block.values.find((cell, at) => isSpreadsheetErrorValue(cell) && (block.places[at] ?? 0) >= skipped * block.columns);
  if (isSpreadsheetErrorValue(failed)) return failed;
  const height = Math.max(0, sparseHeight(block) - skipped);
  const complete = [...numbersByRow(block, skipped)].filter(([, numbers]) => numbers.length === block.columns);
  if (complete.length > 0 && isTooLargeToLayOut(sparseHeight(block), block.columns)) return NUM_ERROR;
  return { rows: complete.map(([, numbers]) => numbers), kept: complete.map(([row]) => row), height, width: height === 0 ? 0 : block.columns };
}

/** The block's complete numeric rows below its first `skipped` rows; its first error cell is the answer. */
export const blockCompleteRows = (block: CellBlock, skipped = 0): CompleteRows | SpreadsheetError =>
  isSparse(block) ? sparseCompleteRows(block, skipped) : completeRows(block.slice(skipped));
