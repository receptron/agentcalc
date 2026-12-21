/**
 * Which bound cells are blank, so no bound: a blank cell, not empty text. A reference's grid reads a blank cell and
 * a formula's empty text (`=""`) both as "", so its blanks are marked as blank elements from the read of where empty
 * text stands; a call already answers a blank element for a blank. Every "" left is text. Pure.
 */

import { BLANK_ELEMENT, isBlankElement } from "../blankElement";
import type { CellArray, CellValue } from "../types";

/** Whether a bound cell is blank: a blank element (a marked blank cell, a call's blank, a left-out side) or null. */
export const isBlankBound = (cell: CellValue): boolean => cell === null || isBlankElement(cell);

/** A reference's `grid` with each "" not at a place in `emptyText` (reading order) as a blank element. */
export function referenceBlanksMarked(grid: CellArray, emptyText: ReadonlySet<number>): CellArray {
  const width = grid[0]?.length ?? 0;
  return grid.map((row, rowIndex) => row.map((cell, col) => (cell === "" && !emptyText.has(rowIndex * width + col) ? BLANK_ELEMENT : cell)));
}
