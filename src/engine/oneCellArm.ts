/**
 * Whether a written argument picks one cell by its text alone: a cell, or an INDEX of one written reference, at
 * whole-number positions written as such whose answer is one cell of it, nothing bracketed. Anything else (a value, a
 * calculated position, a table, a TAKE or DROP slice, a bracketed argument, a reference past the sheet) is not. Pure.
 */

import { stripOuterParens } from "./outerParens";
import { literalMember } from "./unionSliceMembers";
import { wholeCall } from "./heldDecisions";
import { rangeOrCellArea } from "./formulaRefs";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "./excelGrid";
import type { CellArea } from "./cellArea";
import type { CellCoordinates } from "./cellCoordinates";

const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
const REFERENCE = /^\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?$/i;
const WHOLE_NUMBER = /^-?\d+$/;

/** The one cell `text`, spaces around it aside, picks (see the file's note), or null where it picks none or several. */
export function pickedCell(text: string): CellCoordinates | null {
  const written = text.trim();
  if (stripOuterParens(written) !== written) return null;
  const cellArea = CELL.test(written) ? areaOnSheet(written) : null;
  if (cellArea !== null) return { row: cellArea.firstRow, col: cellArea.firstCol };
  const member = literalMember(written);
  const [source = "", ...positions] = wholeCall(written)?.args ?? [];
  const area = member !== null && REFERENCE.test(source.trim()) ? areaOnSheet(source.trim()) : null;
  const counts = positions.map((position) => position.trim());
  const countable = counts.every((count) => WHOLE_NUMBER.test(count));
  const [rows = 0, columns] = counts.map(Number);
  const indexes = member?.name === "INDEX" && area !== null && countable && counts.length <= 2 && indexesOneCell(rows, columns, area);
  return indexes ? indexedCell(rows, columns, area) : null;
}

/** Whether `text` picks one cell (`pickedCell`). */
export const picksOneCell = (text: string): boolean => pickedCell(text) !== null;

/** Whether `text` is one cell written plainly, no brackets, inside the sheet's grid. */
export const isCellOnSheet = (text: string): boolean => CELL.test(text) && areaOnSheet(text) !== null;

/** The area a written reference names, or null where it names none or leaves the sheet. */
function areaOnSheet(reference: string): CellArea | null {
  const area = rangeOrCellArea(reference);
  const onSheet = area !== null && Math.min(area.firstRow, area.firstCol) >= 0 && area.lastRow < EXCEL_ROWS && area.lastCol < EXCEL_COLUMNS;
  return onSheet ? area : null;
}

/** The cell INDEX at `rows` (and `columns`) answers of `area`, the positions inside it. */
function indexedCell(rows: number, columns: number | undefined, area: CellArea): CellCoordinates {
  if (columns !== undefined) return { row: area.firstRow + rows - 1, col: area.firstCol + columns - 1 };
  return area.firstRow === area.lastRow ? { row: area.firstRow, col: area.firstCol + rows - 1 } : { row: area.firstRow + rows - 1, col: area.firstCol };
}

/** Whether INDEX at `rows` (and `columns`) answers one cell inside `area`. */
function indexesOneCell(rows: number, columns: number | undefined, area: CellArea): boolean {
  const [height, width] = [area.lastRow - area.firstRow + 1, area.lastCol - area.firstCol + 1];
  if (columns === undefined) return (height === 1 || width === 1) && rows >= 1 && rows <= height * width;
  return rows >= 1 && columns >= 1 && rows <= height && columns <= width;
}
