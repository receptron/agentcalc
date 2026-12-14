/**
 * PIVOTSHOWAS's rule over a whole drawn pivot: one value field's cells, found under each column node,
 * shown against the base field (pivotBaseShowAs.ts) along the axis that field is on; every other cell kept. Pure.
 */

import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import type { BaseShowValuesAs } from "../pivotSpec";
import { cellIdentity } from "./array-functions-math";
import { drawnPivot, type DrawnPivot, type DrawnShape } from "./pivotDrawnAxes";
import { shownAgainstBase, type BaseItemChoice } from "./pivotBaseShowAs";

/** What to show: which value field (1-based), the option, the base field by name, and the base item. */
export interface ShowAsRequest {
  value: number;
  showAs: BaseShowValuesAs;
  field: CellValue;
  item: BaseItemChoice | null;
}

/**
 * The axis the base field is on and its level there (1 the outermost), or null when no field has that name.
 * A pivot that draws no column field names holds only grand totals, blank whichever column field is named.
 */
function baseFieldOf(pivot: DrawnPivot, field: CellValue): { onRows: boolean; level: number } | null {
  const named = (names: readonly CellValue[]): number => names.findIndex((name) => cellIdentity(name) === cellIdentity(field));
  const row = named(pivot.rowNames);
  if (row >= 0) return { onRows: true, level: row + 1 };
  if (pivot.columnNames === null) return { onRows: false, level: 1 };
  const column = named(pivot.columnNames);
  return column >= 0 ? { onRows: false, level: column + 1 } : null;
}

const transposed = (cells: readonly (readonly CellValue[])[], width: number): CellValue[][] =>
  Array.from({ length: width }, (_, col) => cells.map((row) => row[col] ?? ""));

/** The column of `table` holding value `value` (1-based) under column node `node`. */
const valueColumn = (shape: DrawnShape, node: number, value: number): number => shape.rowFields + node * shape.valueFields + value - 1;

/** `table` with value field `request.value` shown against its base field; #VALUE! when it is no pivot of `shape`, or names no such field or value. */
export function tableShownAgainstBase(table: CellArray, shape: DrawnShape, request: ShowAsRequest): CellArray | SpreadsheetError {
  const pivot = drawnPivot(table, shape);
  const base = pivot === null ? null : baseFieldOf(pivot, request.field);
  if (pivot === null || base === null || request.value < 1 || request.value > shape.valueFields) return VALUE_ERROR;
  const body = table.slice(pivot.headerRows);
  const cells = body.map((row) => pivot.columns.map((_, node) => row[valueColumn(shape, node, request.value)] ?? ""));
  const rule = { showAs: request.showAs, level: base.level, item: request.item };
  const shown = base.onRows
    ? shownAgainstBase(pivot.rows, cells, rule)
    : transposed(shownAgainstBase(pivot.columns, transposed(cells, pivot.columns.length), rule), body.length);
  const changed = body.map((row, r) => row.map((cell, col) => shownCell(shape, request.value, shown[r] ?? [], col) ?? cell));
  return [...table.slice(0, pivot.headerRows), ...changed];
}

/** The shown value for body column `col`, or undefined when that column holds another value field or a row key. */
function shownCell(shape: DrawnShape, value: number, shownRow: readonly CellValue[], col: number): CellValue | undefined {
  const offset = col - shape.rowFields;
  if (offset < 0 || offset % shape.valueFields !== value - 1) return undefined;
  return shownRow[Math.floor(offset / shape.valueFields)];
}
