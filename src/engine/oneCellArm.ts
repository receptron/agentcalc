/**
 * Whether a written argument picks one cell by its text alone: a cell, or an INDEX, TAKE or DROP of one written
 * reference, unbracketed, at whole-number positions written as such whose answer is one cell of it. Anything else (a
 * value, a calculated position, a table, a reference past the sheet) is not. Pure.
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

/** The one cell `text`, brackets aside, picks (see the file's note), or null where it picks none or several. */
export function pickedCell(text: string): CellCoordinates | null {
  const written = stripOuterParens(text.trim()).trim();
  const cellArea = CELL.test(written) ? areaOnSheet(written) : null;
  if (cellArea !== null) return { row: cellArea.firstRow, col: cellArea.firstCol };
  const member = literalMember(written);
  const [source = "", ...positions] = wholeCall(written)?.args ?? [];
  const area = member !== null && REFERENCE.test(source.trim()) ? areaOnSheet(source.trim()) : null;
  const counts = positions.map((position) => position.trim());
  const countable = counts.every((count) => WHOLE_NUMBER.test(count) && Number.isSafeInteger(Number(count)));
  const slices = member !== null && area !== null && countable && slicesOneCell(member.name, counts.map(Number), area);
  return slices ? cellSliced(member.name, counts.map(Number), area) : null;
}

/** The source a TAKE or DROP written as `text` reads, brackets aside; none for a cell, an INDEX or anything else. */
export function takenSource(text: string): CellArea[] {
  const written = stripOuterParens(text.trim()).trim();
  const parts = wholeCall(written);
  const source = parts !== null && (parts.name === "TAKE" || parts.name === "DROP") ? areaOnSheet((parts.args[0] ?? "").trim()) : null;
  return source === null ? [] : [source];
}

/** Whether `text`, brackets aside, picks one cell (`pickedCell`). */
export const picksOneCell = (text: string): boolean => pickedCell(text) !== null;

/** Whether `text` is one cell written plainly, no brackets, inside the sheet's grid. */
export const isCellOnSheet = (text: string): boolean => CELL.test(text) && areaOnSheet(text) !== null;

/** The area a written reference names, or null where it names none or leaves the sheet. */
function areaOnSheet(reference: string): CellArea | null {
  const area = rangeOrCellArea(reference);
  const onSheet = area !== null && Math.min(area.firstRow, area.firstCol) >= 0 && area.lastRow < EXCEL_ROWS && area.lastCol < EXCEL_COLUMNS;
  return onSheet ? area : null;
}

/** Whether `name` at `positions` answers one cell of `area`. */
function slicesOneCell(name: string, positions: readonly number[], area: CellArea): boolean {
  const [height, width] = [area.lastRow - area.firstRow + 1, area.lastCol - area.firstCol + 1];
  const [rows = 0, columns] = positions;
  if (positions.length > 2 || rows === 0 || columns === 0) return false;
  if (name === "INDEX") return indexesOneCell(rows, columns, height, width);
  const kept =
    name === "TAKE"
      ? (size: number, count: number): number => Math.min(Math.abs(count), size)
      : (size: number, count: number): number => size - Math.abs(count);
  return kept(height, rows) === 1 && (columns === undefined ? width : kept(width, columns)) === 1;
}

/** The cell `name` at `positions` answers of `area`, where `slicesOneCell` holds: TAKE keeps the end its count's sign
 *  names, DROP the other. */
function cellSliced(name: string, positions: readonly number[], area: CellArea): CellCoordinates {
  const [rows = 0, columns] = positions;
  if (name === "INDEX") return indexedCell(rows, columns, area);
  const atLastEnd = (count: number): boolean => (name === "TAKE") === count < 0;
  const col = columns !== undefined && atLastEnd(columns) ? area.lastCol : area.firstCol;
  return { row: atLastEnd(rows) ? area.lastRow : area.firstRow, col };
}

/** The cell INDEX at `rows` (and `columns`) answers of `area`, the positions inside it. */
function indexedCell(rows: number, columns: number | undefined, area: CellArea): CellCoordinates {
  if (columns !== undefined) return { row: area.firstRow + rows - 1, col: area.firstCol + columns - 1 };
  return area.firstRow === area.lastRow ? { row: area.firstRow, col: area.firstCol + rows - 1 } : { row: area.firstRow + rows - 1, col: area.firstCol };
}

/** Whether INDEX at `rows` (and `columns`) answers one cell inside an area `height` by `width`. */
function indexesOneCell(rows: number, columns: number | undefined, height: number, width: number): boolean {
  if (columns === undefined) return (height === 1 || width === 1) && rows >= 1 && rows <= height * width;
  return rows >= 1 && columns >= 1 && rows <= height && columns <= width;
}
