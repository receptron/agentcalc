/**
 * The rules of the functions that build and reshape tables: FILTER, SORT, SORTBY, UNIQUE, SEQUENCE,
 * TRANSPOSE, CHOOSECOLS, CHOOSEROWS, HSTACK, VSTACK, TAKE and DROP. Each takes and answers rows of
 * cells; an answer with no cells is #CALC!, an argument out of range #VALUE!, as in Excel.
 */

import { CALC_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { compareCellValues } from "../textComparison";
import { collationIdentity } from "../textCollation";
import type { CellArray, CellValue } from "../types";
import { fitsInSheet } from "../cellArray";
import { blankOrder, transposedFlags } from "./sortBlanks";

type TableResult = CellArray | SpreadsheetError;

const ASCENDING = 1;
const DESCENDING = -1;

const widthOf = (table: CellArray): number => table.reduce((widest, row) => Math.max(widest, row.length), 0);

export const transpose = (table: CellArray): CellArray => Array.from({ length: widthOf(table) }, (_, col) => table.map((row) => row[col] ?? NA_ERROR));

/** Excel's sort order — numbers, text, logical values — in `order`, with errors after all of
 *  them whichever way it runs. */
export function compareForSort(left: CellValue, right: CellValue, order: number): number {
  const [leftError, rightError] = [isSpreadsheetErrorValue(left), isSpreadsheetErrorValue(right)];
  if (leftError || rightError) return Number(leftError) - Number(rightError);
  return order * compareCellValues(left, right);
}

/** #VALUE! when SORT's indexes and orders do not name keys of a table `width` wide (an order other
 *  than 1 or -1, more orders than indexes, an index outside the table), else null. */
export function sortKeysError(width: number, indexes: number[], orders: number[]): SpreadsheetError | null {
  const columns = indexes.map(Math.trunc);
  const pairedOrders = orders.length === 1 ? columns.map(() => orders[0] ?? ASCENDING) : orders;
  if (columns.length === 0 || pairedOrders.length !== columns.length || !pairedOrders.every(isOrder)) return VALUE_ERROR;
  return columns.some((column) => column < 1 || column > width) ? VALUE_ERROR : null;
}

/** One sort key: the cell each row is ordered by, whether that cell is blank, and the direction. */
interface SortKey {
  values: CellValue[];
  blanks: readonly boolean[];
  order: number;
}

const isOrder = (order: number): boolean => order === ASCENDING || order === DESCENDING;

/** How one key orders two rows: a blank cell last, two blank ones alike, then by value. */
function keyOrder({ values, blanks, order }: SortKey, left: number, right: number): number {
  const [leftBlank, rightBlank] = [blanks[left] === true, blanks[right] === true];
  return leftBlank || rightBlank ? blankOrder(leftBlank, rightBlank) : compareForSort(values[left] ?? "", values[right] ?? "", order);
}

/** The rows reordered by the keys in turn, ties kept in their original order (the sort is stable). */
function sortedByKeys(rows: CellArray, keys: SortKey[]): CellArray {
  const positions = rows.map((_, index) => index);
  const byKeys = (left: number, right: number): number => keys.reduce((decided, key) => decided || keyOrder(key, left, right), 0);
  return positions.toSorted(byKeys).map((index) => rows[index] ?? []);
}

/** Which cells of a table are blank, row by row; a table read from no range has none. */
export type BlankRows = readonly (readonly boolean[])[];

/** SORT: by each of the `indexes`-th columns (1-based) in turn, or rows when `byColumn`, a blank cell
 *  last. One order serves every key; otherwise there is one order a key. Anything out of range is #VALUE!. */
export function sortTable(table: CellArray, indexes: number[], orders: number[], byColumn: boolean, blankRows: BlankRows = []): TableResult {
  const rows = byColumn ? transpose(table) : table;
  const blanks = byColumn ? transposedFlags(blankRows) : blankRows;
  const columns = indexes.map(Math.trunc);
  const pairedOrders = orders.length === 1 ? columns.map(() => orders[0] ?? ASCENDING) : orders;
  if (sortKeysError(widthOf(rows), indexes, orders) !== null) return VALUE_ERROR;
  const keys = columns.map((column, key) => ({
    values: rows.map((row) => row[column - 1] ?? ""),
    blanks: rows.map((_, row) => blanks[row]?.[column - 1] === true),
    order: pairedOrders[key] ?? ASCENDING,
  }));
  const sorted = sortedByKeys(rows, keys);
  return byColumn ? transpose(sorted) : sorted;
}

/** A SORTBY key as written: a column of one value per row, or a row of one per column, with which of
 *  its cells are blank. */
export interface ByArray {
  table: CellArray;
  order: number;
  blankRows?: BlankRows;
}

/** A SORTBY key's cells and their blankness, down its column when `tall`, else along its row. */
function byArrayKey({ table: key, order, blankRows = [] }: ByArray, tall: boolean): SortKey {
  if (!tall) return { values: key[0] ?? [], blanks: (key[0] ?? []).map((_, col) => blankRows[0]?.[col] === true), order };
  return { values: key.map((row) => row[0] ?? ""), blanks: key.map((_, row) => blankRows[row]?.[0] === true), order };
}

/** SORTBY: by each key in turn. All keys are columns as tall as the table (its rows are sorted) or
 *  all are rows as wide as it (its columns are); anything else is #VALUE!. */
export function sortTableBy(table: CellArray, byArrays: ByArray[]): TableResult {
  if (byArrays.some(({ order }) => !isOrder(order))) return VALUE_ERROR;
  const tall = byArrays.every(({ table: key }) => widthOf(key) === 1 && key.length === table.length);
  const wide = byArrays.every(({ table: key }) => key.length === 1 && widthOf(key) === widthOf(table));
  if (!tall && !wide) return VALUE_ERROR;
  const keys = byArrays.map((byArray) => byArrayKey(byArray, tall));
  return tall ? sortedByKeys(table, keys) : transpose(sortedByKeys(transpose(table), keys));
}

/** A cell's identity for UNIQUE: two cells share it exactly when Excel finds them equal. */
export function cellIdentity(cell: CellValue): string {
  if (isSpreadsheetErrorValue(cell)) return `e:${cell.code}`;
  if (typeof cell === "string") return `t:${collationIdentity(cell)}`;
  return `${typeof cell}:${String(cell)}`;
}

/** UNIQUE: the distinct rows (columns when `byColumn`) in their first order, compared as Excel
 *  compares cells (text without regard to case); with `exactlyOnce`, those that occur once. */
export function uniqueTable(table: CellArray, byColumn: boolean, exactlyOnce: boolean): TableResult {
  const rows = byColumn ? transpose(table) : table;
  const identities = rows.map((row) => JSON.stringify(row.map(cellIdentity)));
  const counts = identities.reduce((tally, identity) => tally.set(identity, (tally.get(identity) ?? 0) + 1), new Map<string, number>());
  const firstAt = identities.reduce((first, identity, index) => (first.has(identity) ? first : first.set(identity, index)), new Map<string, number>());
  const kept = rows.filter((_, index) => {
    const identity = identities[index] ?? "";
    return exactlyOnce ? counts.get(identity) === 1 : firstAt.get(identity) === index;
  });
  if (kept.length === 0) return CALC_ERROR;
  return byColumn ? transpose(kept) : kept;
}

/** SEQUENCE: `rows` × `columns` numbers from `start`, `step` apart, row by row. A negative size, or
 *  one larger than a sheet holds, is #VALUE!; a zero one #CALC!. */
export function sequence(rows: number, columns: number, start: number, step: number): TableResult {
  const [height, width] = [Math.trunc(rows), Math.trunc(columns)];
  if (height < 0 || width < 0 || !fitsInSheet(height, width)) return VALUE_ERROR;
  if (height === 0 || width === 0) return CALC_ERROR;
  return Array.from({ length: height }, (_, row) => Array.from({ length: width }, (_cell, col) => start + (row * width + col) * step));
}

/** The 0-based positions CHOOSEROWS / CHOOSECOLS pick: 1 is the first, -1 the last; 0 or past the
 *  end is #VALUE!. */
function chosenPositions(picks: number[], size: number): number[] | SpreadsheetError {
  const positions = picks.map(Math.trunc).map((pick) => (pick < 0 ? size + pick : pick - 1));
  return positions.some((position) => position < 0 || position >= size) ? VALUE_ERROR : positions;
}

export function chooseRows(table: CellArray, picks: number[]): TableResult {
  const positions = chosenPositions(picks, table.length);
  return Array.isArray(positions) ? positions.map((position) => table[position] ?? []) : positions;
}

export function chooseColumns(table: CellArray, picks: number[]): TableResult {
  const chosen = chooseRows(transpose(table), picks);
  return Array.isArray(chosen) ? transpose(chosen) : chosen;
}

/** HSTACK: side by side, a shorter table filled down with #N/A. */
export function stackHorizontally(tables: CellArray[]): CellArray {
  const height = tables.reduce((tallest, table) => Math.max(tallest, table.length), 0);
  return Array.from({ length: height }, (_, row) =>
    tables.flatMap((table) => Array.from({ length: widthOf(table) }, (_cell, col) => table[row]?.[col] ?? NA_ERROR)),
  );
}

/** VSTACK: one under another, a narrower table filled across with #N/A. */
export function stackVertically(tables: CellArray[]): CellArray {
  const width = tables.reduce((widest, table) => Math.max(widest, widthOf(table)), 0);
  return tables.flatMap((table) => table.map((row) => Array.from({ length: width }, (_, col) => row[col] ?? NA_ERROR)));
}

/** The kept part of a line of `size` for TAKE: the first `count`, or the last when negative. */
const takenSpan = (count: number, size: number): [number, number] => {
  const kept = Math.min(Math.abs(Math.trunc(count)), size);
  return count < 0 ? [size - kept, size] : [0, kept];
};

/** The kept part for DROP: all but the first `count`, or all but the last when negative. */
const droppedSpan = (count: number, size: number): [number, number] => {
  const dropped = Math.min(Math.abs(Math.trunc(count)), size);
  return count < 0 ? [0, size - dropped] : [dropped, size];
};

function sliced(table: CellArray, rowSpan: [number, number], colSpan: [number, number]): TableResult {
  const rows = table.slice(...rowSpan).map((row) => row.slice(...colSpan));
  return rows.length === 0 || widthOf(rows) === 0 ? CALC_ERROR : rows;
}

/** TAKE: the first (or last, when negative) rows and columns; a count of 0 is #CALC!, one past
 *  the table's size takes all of it. A count left out keeps every row or column. */
export function takeFrom(table: CellArray, rows: number | undefined, columns: number | undefined): TableResult {
  const width = widthOf(table);
  return sliced(table, rows === undefined ? [0, table.length] : takenSpan(rows, table.length), columns === undefined ? [0, width] : takenSpan(columns, width));
}

const isPositiveCount = (count: number | undefined): count is number => count !== undefined && Math.trunc(count) >= 1;

/** ARRAY_CONSTRAIN (Google Sheets): the first rows and columns, as TAKE takes them; a count is
 *  truncated and must be at least 1, else #NUM!. */
export function constrainTo(table: CellArray, rows: number | undefined, columns: number | undefined): TableResult {
  if (!isPositiveCount(rows) || !isPositiveCount(columns)) return NUM_ERROR;
  return takeFrom(table, rows, columns);
}

/** DROP: all but the first (or last, when negative) rows and columns; dropping everything is #CALC!. */
export function dropFrom(table: CellArray, rows: number | undefined, columns: number | undefined): TableResult {
  const width = widthOf(table);
  return sliced(table, droppedSpan(rows ?? 0, table.length), droppedSpan(columns ?? 0, width));
}

/** Whether FILTER keeps the row (or column) one include cell stands for: a logical value as it is,
 *  a number unless it is 0; text is #VALUE!, and an error cell is that error. */
function includes(cell: CellValue): boolean | SpreadsheetError {
  if (isSpreadsheetErrorValue(cell)) return cell;
  if (typeof cell === "boolean") return cell;
  return typeof cell === "number" ? cell !== 0 : VALUE_ERROR;
}

/** FILTER: the rows `include` keeps when it is one column as tall as the table, or the columns when
 *  it is one row as wide; any other shape is #VALUE!. Null when nothing is kept, which the caller
 *  answers with if_empty or #CALC!. */
export function filterTable(table: CellArray, include: CellArray): CellArray | SpreadsheetError | null {
  const [height, width] = [table.length, widthOf(table)];
  const byRows = include.length === height && widthOf(include) === 1;
  const byColumns = !byRows && include.length === 1 && widthOf(include) === width;
  if (!byRows && !byColumns) return VALUE_ERROR;
  const flags = include.flat().map(includes);
  const error = flags.find(isSpreadsheetErrorValue);
  if (error) return error;
  const kept = byRows ? table.filter((_, row) => flags[row] === true) : table.map((row) => row.filter((_, col) => flags[col] === true));
  return kept.length === 0 || widthOf(kept) === 0 ? null : kept;
}
