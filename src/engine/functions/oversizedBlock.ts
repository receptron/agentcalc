/**
 * A table argument laid out row by row, except a reference holding more places than the engine lays out
 * (completeRows.ts), which is kept as its stored cells (sparseCells.ts). Such a block still answers its first error
 * cell (cellBlock.ts); it is never one row or one column, so read as a line it is #VALUE!; read as a table it is #NUM!,
 * the cap's answer, after every earlier check of its reader. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import type { CellArray, CellValue } from "../types";
import type { CellBlock } from "./cellBlock";
import { isTooLargeToLayOut } from "./completeRows";

const isOversized = (block: CellBlock): block is SparseGrid => !Array.isArray(block);

/** A reference's height and width, as written. */
export interface ReferenceSize {
  rows: number;
  columns: number;
}

/** The stored cells of a reference too large to lay out, read only then and kept only without fillers (a value at
 *  every place not kept, whose first error cell `blockFirstError` would miss); every other block laid out. */
export function gridUnlessOversized(size: ReferenceSize | null, readStored: () => SparseGrid | null | undefined, layOut: () => CellArray): CellBlock {
  const stored = size && isTooLargeToLayOut(size.rows, size.columns) ? readStored() : null;
  return stored && stored.fillers === undefined ? stored : layOut();
}

/** The block as one row or one column through `lineOf`; #VALUE! for a block too large to lay out. */
export const oversizedLineOf = (block: CellBlock, lineOf: (grid: CellArray) => CellValue[] | SpreadsheetError): CellValue[] | SpreadsheetError =>
  isOversized(block) ? VALUE_ERROR : lineOf(block);

/** An error cell of a block too large to lay out, at its row and column as the block is read. */
interface PlacedError {
  row: number;
  column: number;
  error: SpreadsheetError;
}

const isEarlier = (entry: PlacedError, first: PlacedError | undefined): boolean =>
  first === undefined || entry.row < first.row || (entry.row === first.row && entry.column < first.column);

/** The first error cell, in reading order, of the stored cells of a block too large to lay out, past its first `skipped`
 *  rows; read with its columns as rows when `transposed`. */
export function firstErrorPast(block: SparseGrid, skipped: number, transposed: boolean): SpreadsheetError | undefined {
  const errors = block.places.flatMap((place, index): PlacedError[] => {
    const error = block.values[index];
    if (!isSpreadsheetErrorValue(error)) return [];
    const [row, column] = [Math.floor(place / block.columns), place % block.columns];
    const placed = transposed ? { row: column, column: row, error } : { row, column, error };
    return placed.row >= skipped ? [placed] : [];
  });
  return errors.reduce<PlacedError | undefined>((first, entry) => (isEarlier(entry, first) ? entry : first), undefined)?.error;
}

/** The block's rows; #NUM! for a block too large to lay out. */
export const laidOutRows = (block: CellBlock): CellArray | SpreadsheetError => (isOversized(block) ? NUM_ERROR : block);
