/**
 * A table argument as it was read: laid out row by row, or, for a reference reaching past the sheet, kept as its
 * stored cells (sparseCells.ts) so a block of billions of blank places is never built. The listwise readers ask
 * it for its first error cell, its height, one row, and its complete numeric rows (completeRows.ts). Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { cellAt, type SparseCells, type SparseGrid } from "../sparseCells";
import type { CellArray, CellValue } from "../types";
import { completeRows, firstErrorCell, isTooLargeToLayOut, type CompleteRows } from "./completeRows";

export type CellBlock = CellArray | SparseGrid;

export const isSparse = (block: CellBlock): block is SparseGrid => !Array.isArray(block);

/** How many rows a sparse block has. */
const sparseHeight = ({ size, columns }: SparseGrid): number => (columns === 0 ? 0 : size / columns);

/** Each column of a stored block as its own stored cells, a place per row. */
export function storedColumns(block: SparseGrid): SparseCells[] {
  const { columns, places, values } = block;
  const height = sparseHeight(block);
  const split = Array.from({ length: columns }, (): { places: number[]; values: CellValue[] } => ({ places: [], values: [] }));
  places.forEach((place, at) => {
    const column = split[place % columns];
    column?.places.push(Math.floor(place / columns));
    column?.values.push(values[at] ?? "");
  });
  return split.map((column) => ({ size: height, ...column }));
}

/** The block's first error cell in reading order. */
export const blockFirstError = (block: CellBlock): SpreadsheetError | undefined =>
  isSparse(block) ? block.values.find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell)) : firstErrorCell(block);

export const blockHeight = (block: CellBlock): number => (isSparse(block) ? sparseHeight(block) : block.length);

/** A block's height, its first row's width, and whether every row is that wide. */
export interface BlockShape {
  height: number;
  width: number;
  even: boolean;
}

export function blockShape(block: CellBlock): BlockShape {
  if (isSparse(block)) return { height: sparseHeight(block), width: sparseHeight(block) === 0 ? 0 : block.columns, even: true };
  const width = block[0]?.length ?? 0;
  return { height: block.length, width, even: block.every((row) => row.length === width) };
}

/** The cell at a row and column of the block, a place holding none blank (""). */
export function blockCellAt(block: CellBlock): (row: number, column: number) => CellValue {
  if (!isSparse(block)) return (row, column) => block[row]?.[column] ?? "";
  const at = cellAt(block);
  return (row, column) => at(row * block.columns + column);
}

/** How many places the block has read as one line, its blanks included. */
export const blockCount = (block: CellBlock): number => (isSparse(block) ? block.size : block.reduce((count, row) => count + row.length, 0));

/** The block's cells in reading order, without the blank places a sparse block does not keep. */
export const blockKeptCells = (block: CellBlock): CellValue[] => (isSparse(block) ? [...block.values] : block.flat());

/** A sparse block without its first `rows` rows and first `columns` columns, its places renumbered. */
function sparseWithout(block: SparseGrid, rows: number, columns: number): SparseGrid {
  const width = block.columns - columns;
  const kept = block.places.flatMap((place, at) => {
    const [row, column] = [Math.floor(place / block.columns), place % block.columns];
    return row >= rows && column >= columns ? [{ place: (row - rows) * width + column - columns, value: block.values[at] ?? "" }] : [];
  });
  const size = Math.max(0, sparseHeight(block) - rows) * width;
  return { size, columns: width, places: kept.map(({ place }) => place), values: kept.map(({ value }) => value) };
}

/** The block without its first `rows` rows and first `columns` columns. */
export const blockWithout = (block: CellBlock, rows: number, columns: number): CellBlock =>
  isSparse(block) ? sparseWithout(block, rows, columns) : block.slice(rows).map((row) => row.slice(columns));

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
 *  places holds a kept number, so the blank places past the sheet keep none. */
function storedCompleteRows(block: SparseGrid, skipped: number): CompleteRows | SpreadsheetError {
  const failed = block.values.find((cell, at) => isSpreadsheetErrorValue(cell) && (block.places[at] ?? 0) >= skipped * block.columns);
  if (isSpreadsheetErrorValue(failed)) return failed;
  const height = Math.max(0, sparseHeight(block) - skipped);
  const complete = [...numbersByRow(block, skipped)].filter(([, numbers]) => numbers.length === block.columns);
  return { rows: complete.map(([, numbers]) => numbers), kept: complete.map(([row]) => row), height, width: height === 0 ? 0 : block.columns };
}

/** storedCompleteRows, except that a block too large to lay out answers only when no row is complete: its kept rows
 *  would carry its width into fits the dense read never reached. */
function sparseCompleteRows(block: SparseGrid, skipped: number): CompleteRows | SpreadsheetError {
  const read = storedCompleteRows(block, skipped);
  if (isSpreadsheetErrorValue(read) || read.rows.length === 0) return read;
  return isTooLargeToLayOut(sparseHeight(block), block.columns) ? NUM_ERROR : read;
}

/** The block's complete numeric rows below its first `skipped` rows; its first error cell is the answer. */
export const blockCompleteRows = (block: CellBlock, skipped = 0): CompleteRows | SpreadsheetError =>
  isSparse(block) ? sparseCompleteRows(block, skipped) : completeRows(block.slice(skipped));

/** blockCompleteRows without the cap, for a reader whose computation grows only with the complete rows kept and whose
 *  answer is at most one cell per row, which a single column always fits. */
export const blockKeptCompleteRows = (block: CellBlock): CompleteRows | SpreadsheetError =>
  isSparse(block) ? storedCompleteRows(block, 0) : completeRows(block);

/** A block too large to lay out read as a table of numbers: its first error cell, then #VALUE! for a place holding no
 *  number (a blank at every place no cell is kept), else #NUM!, the cap's answer, for numbers it could not lay out. */
export function storedNumberTableRefusal(block: SparseGrid, isNumberCell: (cell: CellValue) => boolean): SpreadsheetError {
  const error = block.values.find(isSpreadsheetErrorValue);
  if (error !== undefined) return error;
  return block.places.length === block.size && block.values.every(isNumberCell) ? NUM_ERROR : VALUE_ERROR;
}
