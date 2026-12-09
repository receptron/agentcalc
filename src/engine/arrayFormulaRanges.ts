/**
 * A sheet's array formulas entered with Ctrl+Shift+Enter, each an A1 range (`C2:C5`, or one cell `C2`) whose
 * top-left cell holds the formula and which the formula's answer fills (arrayFormulaFit.ts). Pure.
 */
import { parseRangeBounds } from "./formulaRefs";
import { isAreaOnExcelGrid } from "./excelGrid";
import { indexToColumn } from "./parser";
import type { TableShape } from "./arrayExpression";

/** An array formula's range: its top-left cell (0-based) and its size. */
export interface ArrayFormulaRange extends TableShape {
  row: number;
  col: number;
}

/** The range `written` names, or null for anything but a range or a cell on the sheet's grid. */
export function arrayFormulaRangeOf(written: unknown): ArrayFormulaRange | null {
  if (typeof written !== "string" || written.includes("!")) return null;
  const text = written.trim();
  const bounds = parseRangeBounds(text.includes(":") ? text : `${text}:${text}`);
  if (bounds === null || !isAreaOnExcelGrid(bounds)) return null;
  const { startRow, endRow, startCol, endCol } = bounds;
  return { row: startRow - 1, col: startCol, rows: endRow - startRow + 1, columns: endCol - startCol + 1 };
}

/** The ranges of `arrayFormulas` by their top-left cell's `row,col` key; an entry that is not a range, or
 *  whose cell an earlier entry already starts at, is left out. */
export function arrayFormulaRanges(arrayFormulas: unknown): ReadonlyMap<string, ArrayFormulaRange> {
  const entries: unknown[] = Array.isArray(arrayFormulas) ? arrayFormulas : [];
  return entries.reduce<Map<string, ArrayFormulaRange>>((byAnchor, written) => {
    const range = arrayFormulaRangeOf(written);
    const key = range === null ? null : `${range.row},${range.col}`;
    if (range !== null && key !== null && !byAnchor.has(key)) byAnchor.set(key, range);
    return byAnchor;
  }, new Map());
}

const addressOf = (row: number, col: number): string => `${indexToColumn(col)}${row + 1}`;

/** `range` as Excel writes an array formula's `ref`: `C2:C5`, or `C2` for one cell. */
export function arrayRangeText({ row, col, rows, columns }: ArrayFormulaRange): string {
  const first = addressOf(row, col);
  return rows === 1 && columns === 1 ? first : `${first}:${addressOf(row + rows - 1, col + columns - 1)}`;
}
