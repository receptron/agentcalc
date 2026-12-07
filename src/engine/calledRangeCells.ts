/**
 * The cells of a table a call answers where a range is read (`SUM(SORT(A1:A9))`), as a range's cells are
 * read: the numeric read keeps the numbers, a read skipping blanks leaves out a blank element as it leaves out
 * a blank cell (Excel's COUNT and AVERAGE skip one: `COUNT(SORT(A1:A3))` is 2 with A2 empty), and any other
 * read has a blank element as 0, as before blank elements existed. Pure.
 */

import { blankElementRead, isBlankElement } from "./blankElement";
import { isRangeNumber } from "./numericCoercion";
import type { CellValue } from "./types";

/** Which read of a range is made: numbers only, or every cell but the blank ones, or every cell. */
export interface CalledCellsReading {
  numericOnly: boolean;
  skipBlanks?: boolean;
}

/** The cells `cells` (a call's table, its blank elements kept) as `reading` reads them. */
export function calledRangeCells(cells: readonly CellValue[], reading: CalledCellsReading): CellValue[] {
  if (reading.numericOnly) return cells.filter((value) => value !== "" && isRangeNumber(value));
  if (reading.skipBlanks === true) return cells.filter((value) => !isBlankElement(value));
  return cells.map((value) => blankElementRead(value, "number"));
}
