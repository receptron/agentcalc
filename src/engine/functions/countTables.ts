/**
 * Reading a table of counts (FISHER.TEST's, MCNEMAR.TEST's, CHISQ.CONTINGENCY's, CRAMERS.V's): the
 * first error cell is the answer, another shape #N/A, a cell that is not a number #VALUE!, and a
 * count below 0, or not whole where whole counts are required, #NUM!. A reference too large to lay out is read as its
 * stored cells, so its blank places answer #VALUE! after the same checks.
 */

import type { FunctionContext } from "../registry";
import { NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import type { CellArray } from "../types";
import { blockFirstError, blockShape, isSparse, type BlockShape } from "./cellBlock";
import { cellGridUnlessOversized, type Read } from "./table-args";

const TABLE_SIDE = 2;

export interface CountTableRule {
  whole: boolean;
  fits: (shape: BlockShape) => boolean;
}

export const anyShape = ({ height }: BlockShape): boolean => height > 0;

export const isTwoByTwo = ({ height, width, even }: BlockShape): boolean => height === TABLE_SIDE && width === TABLE_SIDE && even;

export const isNumberRow = (row: CellArray[number]): row is number[] => row.every((cell) => typeof cell === "number");

/** The counts of the table argument at `index`, row by row. */
export function countTable(args: string[], context: FunctionContext, index: number, { whole, fits }: CountTableRule): Read<number[][]> {
  const block = cellGridUnlessOversized(args, context, index);
  const error = blockFirstError(block);
  if (error) return error;
  if (!fits(blockShape(block))) return NA_ERROR;
  return isSparse(block) ? oversizedCounts(block) : laidOutCounts(block, whole);
}

/** A table too large to lay out: a blank place or a cell that is not a number is #VALUE!, as in a laid-out table;
 *  a table of numbers in every place is past the layout cap. */
export const oversizedCounts = ({ size, places, values }: SparseGrid): SpreadsheetError =>
  places.length === size && values.every((cell) => typeof cell === "number") ? NUM_ERROR : VALUE_ERROR;

function laidOutCounts(grid: CellArray, whole: boolean): Read<number[][]> {
  const counts = grid.filter(isNumberRow);
  if (counts.length !== grid.length) return VALUE_ERROR;
  const allowed = (count: number): boolean => count >= 0 && (!whole || Number.isInteger(count));
  return counts.every((row) => row.every(allowed)) ? counts : NUM_ERROR;
}
