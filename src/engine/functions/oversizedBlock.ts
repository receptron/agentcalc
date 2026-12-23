/**
 * A table argument laid out row by row, except a reference holding more places than the engine lays out
 * (completeRows.ts), which is kept as its stored cells (sparseCells.ts). Such a block still answers its first error
 * cell (cellBlock.ts); it is never one row or one column, so read as a line it is #VALUE!, and read as a table it is
 * #NUM!, as the engine answers wherever a table is too large to lay out. Pure.
 */

import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import type { CellArray, CellValue } from "../types";
import type { CellBlock } from "./cellBlock";
import { isTooLargeToLayOut } from "./completeRows";

const isOversized = (block: CellBlock): block is SparseGrid => !Array.isArray(block);

/** The stored cells when they stand for a block too large to lay out and hold no filler (a value at every place not
 *  kept, whose first error cell `blockFirstError` would miss); else the block laid out. */
export function gridUnlessOversized(stored: SparseGrid | null | undefined, layOut: () => CellArray): CellBlock {
  const rows = stored && stored.columns > 0 ? stored.size / stored.columns : 0;
  return stored && stored.fillers === undefined && isTooLargeToLayOut(rows, stored.columns) ? stored : layOut();
}

/** The block as one row or one column through `lineOf`; #VALUE! for a block too large to lay out. */
export const oversizedLineOf = (block: CellBlock, lineOf: (grid: CellArray) => CellValue[] | SpreadsheetError): CellValue[] | SpreadsheetError =>
  isOversized(block) ? VALUE_ERROR : lineOf(block);

/** The block's rows; #NUM! for a block too large to lay out. */
export const laidOutRows = (block: CellBlock): CellArray | SpreadsheetError => (isOversized(block) ? NUM_ERROR : block);
