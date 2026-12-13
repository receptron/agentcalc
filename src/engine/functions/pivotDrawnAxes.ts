/**
 * A table drawn as a pivot draws it (PIVOTBY or GROUPBY, field headers shown, a subtotal for every field
 * but the last, the grand totals after), read back into its parts: the header rows, each body row's and each
 * value column's axis node, and where a field sits. The nodes are parsed by how the layout is made (each
 * block of rows sharing their first keys closed by its subtotal, the grand total last), not by blank keys,
 * so an item that is a blank cell is never read as a subtotal. Pure.
 */

import type { CellArray, CellValue } from "../types";
import { isSpreadsheetErrorValue, NA_ERROR } from "../spreadsheet-errors";
import { cellIdentity } from "./array-functions-math";

/** A node of a drawn axis: how many of its fields' keys it fixes (0 the grand total), and those keys. */
export interface DrawnNode {
  level: number;
  key: CellValue[];
}

const GRAND_TOTAL: DrawnNode = { level: 0, key: [] };

/** The runs of consecutive entries holding the same key at `place`. */
function runsAt(keys: readonly (readonly CellValue[])[], place: number): (readonly CellValue[])[][] {
  return keys.reduce<(readonly CellValue[])[][]>((runs, key) => {
    const last = runs.at(-1);
    const first = last?.[0];
    if (last !== undefined && first !== undefined && cellIdentity(first[place] ?? "") === cellIdentity(key[place] ?? "")) last.push(key);
    else runs.push([key]);
    return runs;
  }, []);
}

/** The nodes of entries that share their first `fixed` keys: leaves at the last field, else a run per next key, each closed by its subtotal. */
function nodesBelow(keys: readonly (readonly CellValue[])[], fixed: number, fields: number): DrawnNode[] {
  if (fixed >= fields - 1) return keys.map((key) => ({ level: fields, key: key.slice(0, fields) }));
  return runsAt(keys, fixed).flatMap((run) => {
    const subtotal: DrawnNode = { level: fixed + 1, key: (run.at(-1) ?? []).slice(0, fixed + 1) };
    return [...nodesBelow(run.slice(0, -1), fixed + 1, fields), subtotal];
  });
}

/** The nodes of an axis of `fields` fields from each entry's key cells in drawn order, the last the grand total. */
export function drawnAxisNodes(keys: readonly (readonly CellValue[])[], fields: number): DrawnNode[] {
  if (keys.length === 0) return [];
  if (fields === 0) return keys.map(() => GRAND_TOTAL);
  return [...nodesBelow(keys.slice(0, -1), 0, fields), GRAND_TOTAL];
}

/** The shape of a drawn pivot: its fields on each axis and its value columns under each column node. */
export interface DrawnShape {
  rowFields: number;
  columnFields: number;
  valueFields: number;
}

/** A drawn pivot read back: its header rows, its body rows' nodes and its column nodes, each spanning the value columns. */
export interface DrawnPivot {
  headerRows: number;
  rows: DrawnNode[];
  columns: DrawnNode[];
  /** The names of the row fields, then those of the column fields, as the headers spell them (null when not drawn). */
  rowNames: CellValue[];
  columnNames: CellValue[] | null;
}

/** PIVOTBY over no rows folds its column key rows away: a header row of #N/A, the names row and the grand total row, one column node wide. */
const FOLDED_EMPTY_HEADER_ROWS = 2;
const FOLDED_EMPTY_HEIGHT = FOLDED_EMPTY_HEADER_ROWS + 1;

const isFoldedEmptyHeader = (row: readonly CellValue[] | undefined, width: number): boolean =>
  row !== undefined && row.length === width && row.every((cell) => isSpreadsheetErrorValue(cell) && cell.code === NA_ERROR.code);

const isFoldedEmpty = (table: CellArray, shape: DrawnShape): boolean =>
  shape.columnFields > 0 &&
  shape.valueFields >= 1 &&
  table.length === FOLDED_EMPTY_HEIGHT &&
  isFoldedEmptyHeader(table[0], shape.rowFields + shape.valueFields);

/** An empty PIVOTBY read back: its only cells are grand totals, and it draws no column field names. */
function foldedEmptyPivot(table: CellArray, shape: DrawnShape): DrawnPivot {
  return {
    headerRows: FOLDED_EMPTY_HEADER_ROWS,
    rows: [GRAND_TOTAL],
    columns: [GRAND_TOTAL],
    rowNames: (table[FOLDED_EMPTY_HEADER_ROWS - 1] ?? []).slice(0, shape.rowFields),
    columnNames: null,
  };
}

/** How many rows sit above the body: the names row alone, or the column field row, the column key rows and the names row. */
const headerRowCount = (shape: DrawnShape): number => (shape.columnFields === 0 ? 1 : shape.columnFields + 2);

/** The key cells of each column node: under the column key rows, every `valueFields`-th column after the row keys. */
function columnKeys(table: CellArray, shape: DrawnShape): CellValue[][] {
  const width = table[0]?.length ?? 0;
  const count = Math.floor((width - shape.rowFields) / shape.valueFields);
  const keyRows = table.slice(1, 1 + shape.columnFields);
  return Array.from({ length: count }, (_, node) => keyRows.map((row) => row[shape.rowFields + node * shape.valueFields] ?? ""));
}

/** Whether `width` columns hold the row keys and whole column nodes: one node without column fields, at least two with them. */
function fitsShape(width: number, shape: DrawnShape): boolean {
  const valueColumns = width - shape.rowFields;
  if (shape.valueFields < 1 || valueColumns < shape.valueFields || valueColumns % shape.valueFields !== 0) return false;
  return shape.columnFields === 0 ? valueColumns === shape.valueFields : valueColumns > shape.valueFields;
}

/** The column field names: the first over the first value column, each next one a column node further on. */
const columnFieldNames = (table: CellArray, shape: DrawnShape): CellValue[] =>
  Array.from({ length: shape.columnFields }, (_, place) => table[0]?.[shape.rowFields + place * shape.valueFields] ?? "");

/** `table` read back as a pivot of `shape`, or null when its size does not fit one. */
export function drawnPivot(table: CellArray, shape: DrawnShape): DrawnPivot | null {
  if (isFoldedEmpty(table, shape)) return foldedEmptyPivot(table, shape);
  const headerRows = headerRowCount(shape);
  if (table.length <= headerRows || !fitsShape(table[0]?.length ?? 0, shape)) return null;
  const columnNodes = shape.columnFields === 0 ? [GRAND_TOTAL] : drawnAxisNodes(columnKeys(table, shape), shape.columnFields);
  return {
    headerRows,
    rows: drawnAxisNodes(
      table.slice(headerRows).map((row) => row.slice(0, shape.rowFields)),
      shape.rowFields,
    ),
    columns: columnNodes,
    rowNames: (table[headerRows - 1] ?? []).slice(0, shape.rowFields),
    columnNames: columnFieldNames(table, shape),
  };
}
