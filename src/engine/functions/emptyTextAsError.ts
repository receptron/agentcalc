/**
 * A reference's cells with its empty text (a formula answering "") as #VALUE!: the grid reads a blank cell and
 * empty text both as "", and the read of where empty text stands says which is which. Pure.
 */

import { VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray } from "../types";

/** `grid` with each cell at a place in `emptyText` (reading order) as #VALUE!. */
export function emptyTextAsError(grid: CellArray, emptyText: ReadonlySet<number>): CellArray {
  if (emptyText.size === 0) return grid;
  const width = grid[0]?.length ?? 0;
  return grid.map((row, rowIndex) => row.map((cell, col) => (emptyText.has(rowIndex * width + col) ? VALUE_ERROR : cell)));
}
