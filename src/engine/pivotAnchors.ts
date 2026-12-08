/**
 * A sheet's cells with each of its pivots' formulas at the pivot's anchor (pivotFormula.ts), which the
 * calculator places before calculating: the stored cells never hold them, so a saved workbook keeps
 * the pivot as its definition. An anchor holding something is left as it is. Pure: a new grid.
 */

import { isEmptyCell } from "./cellEmpty";
import { pivotFormula } from "./pivotFormula";
import type { PivotTable } from "./pivotTables";
import type { SpreadsheetCell } from "./types";

/** Whether `pivot`'s anchor in `data` holds nothing, so the pivot can be placed there. */
export const anchorIsFree = (data: readonly (readonly unknown[])[], pivot: PivotTable): boolean => isEmptyCell(data[pivot.anchor.row]?.[pivot.anchor.col]);

/** `row` with `cell` at `col`; any gap before it stays unset, as a ragged row's missing cells are. */
function withCellAt(row: readonly SpreadsheetCell[], col: number, cell: SpreadsheetCell): SpreadsheetCell[] {
  const copied = [...row];
  copied[col] = cell;
  return copied;
}

/** `data` with `pivot`'s formula at its anchor, rows added below to reach it. */
function withPivotAt(data: SpreadsheetCell[][], pivot: PivotTable, sheetName: string): SpreadsheetCell[][] {
  const { row, col } = pivot.anchor;
  const rows = Array.from({ length: Math.max(data.length, row + 1) }, (_, index) => data[index] ?? []);
  rows[row] = withCellAt(rows[row] ?? [], col, { v: pivotFormula(pivot, sheetName) });
  return rows;
}

/** `data` with every pivot whose anchor is free placed, in order: an earlier pivot's anchor is taken for a later one. */
export function withPivotAnchors(data: SpreadsheetCell[][], pivots: readonly PivotTable[] | undefined, sheetName: string): SpreadsheetCell[][] {
  return (pivots ?? []).reduce((placed, pivot) => (anchorIsFree(placed, pivot) ? withPivotAt(placed, pivot, sheetName) : placed), data);
}
