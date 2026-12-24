/**
 * Whether a reference reaches the cell being calculated, read from its text alone: a slice cut from such a range reads
 * that cell, which is the formula's own loop. Pure.
 */
import type { CellCoordinates } from "./cellCoordinates";
import { rangeOrCellArea } from "./formulaRefs";
import { splitSheetReference } from "./sheetReference";

/** Where a formula is being calculated: its cell and its sheet, either unknown outside a sheet. */
export interface OwnCell {
  cell: CellCoordinates | undefined;
  sheet: string | undefined;
}

/** Whether `reference` (a cell or range, perhaps on a named sheet) holds `own`'s cell; an unknown cell is never held,
 *  and a named sheet beside an unknown own sheet counts as held, so the reach is never missed. */
export function reachesOwnCell(reference: string, { cell, sheet }: OwnCell): boolean {
  const qualified = splitSheetReference(reference.trim());
  const area = rangeOrCellArea(qualified?.ref ?? reference);
  if (!area || !cell) return false;
  if (qualified && qualified.sheetName.toUpperCase() !== sheet?.toUpperCase()) return sheet === undefined;
  return cell.row >= area.firstRow && cell.row <= area.lastRow && cell.col >= area.firstCol && cell.col <= area.lastCol;
}
