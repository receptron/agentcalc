/**
 * Reading a table of counts (FISHER.TEST's, MCNEMAR.TEST's, CHISQ.CONTINGENCY's, CRAMERS.V's): the
 * first error cell is the answer, another shape #N/A, a cell that is not a number #VALUE!, and a
 * count below 0, or not whole where whole counts are required, #NUM!.
 */

import type { FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { cellGrid, type Read } from "./table-args";

const TABLE_SIDE = 2;

export interface CountTableRule {
  whole: boolean;
  fits: (grid: CellArray) => boolean;
}

export const isTwoByTwo = (grid: CellArray): boolean => grid.length === TABLE_SIDE && grid.every((row) => row.length === TABLE_SIDE);

export const isNumberRow = (row: CellArray[number]): row is number[] => row.every((cell) => typeof cell === "number");

/** The counts of the table argument at `index`, row by row. */
export function countTable(args: string[], context: FunctionContext, index: number, { whole, fits }: CountTableRule): Read<number[][]> {
  const grid = cellGrid(args, context, index);
  const error = grid.flat().find(isSpreadsheetErrorValue);
  if (error) return error;
  if (!fits(grid)) return NA_ERROR;
  const counts = grid.filter(isNumberRow);
  if (counts.length !== grid.length) return VALUE_ERROR;
  const allowed = (count: number): boolean => count >= 0 && (!whole || Number.isInteger(count));
  return counts.every((row) => row.every(allowed)) ? counts : NUM_ERROR;
}
