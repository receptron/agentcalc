/**
 * Whether a written argument picks one cell by its text alone: a cell, or an INDEX, TAKE or DROP of one written
 * reference at literal positions whose answer is one cell of it. Anything else (a value, a calculated position, a
 * table, a reference past the sheet) is not. Pure.
 */

import { stripOuterParens } from "./outerParens";
import { literalMember } from "./unionSliceMembers";
import { wholeCall } from "./heldDecisions";
import { rangeOrCellArea } from "./formulaRefs";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "./excelGrid";
import type { CellArea } from "./cellArea";

const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;

/** Whether `text`, brackets aside, picks one cell (see the file's note). */
export function picksOneCell(text: string): boolean {
  const written = stripOuterParens(text.trim()).trim();
  if (CELL.test(written)) return areaOnSheet(written) !== null;
  const member = literalMember(written);
  const area = member === null ? null : areaOnSheet(member.source);
  if (member === null || area === null) return false;
  const positions = (wholeCall(written)?.args ?? []).slice(1).map(Number);
  return slicesOneCell(member.name, positions, area);
}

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

/** Whether INDEX at `rows` (and `columns`) answers one cell inside an area `height` by `width`. */
function indexesOneCell(rows: number, columns: number | undefined, height: number, width: number): boolean {
  if (columns === undefined) return (height === 1 || width === 1) && rows >= 1 && rows <= height * width;
  return rows >= 1 && columns >= 1 && rows <= height && columns <= width;
}
