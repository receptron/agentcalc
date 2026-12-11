/**
 * The rules of TABLE.COMPARE: two versions of a table matched on key columns, as pandas'
 * `merge(how="outer", indicator=True)` finds the rows on one side only and `DataFrame.compare` the
 * values that changed in the rows on both. Keys match as MERGE matches them; cells are equal by the
 * same exact identity (blank equals blank, as NaN against NaN in compare; 1 never equals "1"), or two
 * numbers within a tolerance (table-compare-tolerance.ts).
 */

import { fitsInSheet } from "../cellArray";
import { CALC_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { joinedPairs, type MergeSide, type Pair } from "./table-merge-math";
import { hasUniqueKeys } from "./table-merge-validate";
import { exactIdentity } from "./table-reshape-math";
import { unchanged, type Tolerance } from "./table-compare-tolerance";

type CompareStatus = "added" | "removed" | "changed" | "added column" | "removed column";

/** The answer's columns after the keys. */
export const COMPARE_HEADER: readonly CellValue[] = ["status", "column", "old", "new"];

/** The value columns both versions have (old's column beside new's, in old's order), and those only one has. */
export interface ColumnMatch {
  shared: (readonly [number, number])[];
  removed: number[];
  added: number[];
}

/** Column names for a table without a header row: 1, 2, … across its widest row. */
export const positionHeader = (rows: CellArray): CellValue[] =>
  Array.from({ length: Math.max(0, ...rows.map((row) => row.length)) }, (_cell, column) => column + 1);

const cellAt = (side: MergeSide, row: number, column: number): CellValue => side.body[row]?.[column] ?? "";

const nameOf = (side: MergeSide, column: number): string => exactIdentity(side.header[column] ?? "");

/** The columns of `side` that are not keys, in order. */
const valueColumns = (side: MergeSide): number[] => side.header.map((_name, column) => column).filter((column) => !side.keys.includes(column));

const repeatsName = (side: MergeSide, columns: readonly number[]): boolean => new Set(columns.map((column) => nameOf(side, column))).size !== columns.length;

/** The value columns matched by name; null when a side repeats a name, which matches no one column. */
export function matchedColumns(old: MergeSide, next: MergeSide): ColumnMatch | null {
  const [oldColumns, newColumns] = [valueColumns(old), valueColumns(next)];
  if (repeatsName(old, oldColumns) || repeatsName(next, newColumns)) return null;
  const newByName = new Map(newColumns.map((column) => [nameOf(next, column), column]));
  const oldNames = new Set(oldColumns.map((column) => nameOf(old, column)));
  const shared = oldColumns.flatMap((column): (readonly [number, number])[] => {
    const partner = newByName.get(nameOf(old, column));
    return partner === undefined ? [] : [[column, partner]];
  });
  const removed = oldColumns.filter((column) => !newByName.has(nameOf(old, column)));
  return { shared, removed, added: newColumns.filter((column) => !oldNames.has(nameOf(next, column))) };
}

/** A pair's key cells, from whichever version has the row. */
function pairKeys(old: MergeSide, next: MergeSide, [oldRow, newRow]: Pair): CellValue[] {
  if (oldRow !== null) return old.keys.map((column) => cellAt(old, oldRow, column));
  return next.keys.map((column) => cellAt(next, newRow ?? 0, column));
}

/** A pair's differences: one row for a row on one side only, else a row per changed shared column. */
function pairRows(old: MergeSide, next: MergeSide, shared: ColumnMatch["shared"], pair: Pair, tolerance: Tolerance | null): CellValue[][] {
  const keys = pairKeys(old, next, pair);
  const [oldRow, newRow] = pair;
  if (oldRow === null) return [[...keys, "added", "", "", ""]];
  if (newRow === null) return [[...keys, "removed", "", "", ""]];
  return shared
    .filter(([oldColumn, newColumn]) => !unchanged(cellAt(old, oldRow, oldColumn), cellAt(next, newRow, newColumn), tolerance))
    .map(([oldColumn, newColumn]) => keys.concat(["changed", old.header[oldColumn] ?? "", cellAt(old, oldRow, oldColumn), cellAt(next, newRow, newColumn)]));
}

/** A row naming a column one version has alone; its key cells blank. */
const columnRow = (side: MergeSide, column: number, status: CompareStatus, keyCount: number): CellValue[] => [
  ...Array.from({ length: keyCount }, () => ""),
  status,
  side.header[column] ?? "",
  "",
  "",
];

/** Every difference, without a header: the columns one version has alone, then the rows in MERGE's outer order. */
function differences(old: MergeSide, next: MergeSide, columns: ColumnMatch, tolerance: Tolerance | null): CellValue[][] {
  const keyCount = old.keys.length;
  return [
    ...columns.removed.map((column) => columnRow(old, column, "removed column", keyCount)),
    ...columns.added.map((column) => columnRow(next, column, "added column", keyCount)),
    ...joinedPairs(old, next, "outer").flatMap((pair) => pairRows(old, next, columns.shared, pair, tolerance)),
  ];
}

/** The answer's header row: old's key headers, then the compare columns. */
const headerRow = (old: MergeSide): CellValue[] => [...old.keys.map((column) => old.header[column] ?? ""), ...COMPARE_HEADER];

/** TABLE.COMPARE's answer: #VALUE! for keys that repeat on a side or do not pair up, or a value name a
 *  side repeats; the header row (when `withHeader`) above the differences, a value within `tolerance` unchanged;
 *  #CALC! for no row at all, #NUM! for an answer past the sheet. */
export function comparedTable(old: MergeSide, next: MergeSide, withHeader: boolean, tolerance: Tolerance | null = null): CellArray | SpreadsheetError {
  const columns = matchedColumns(old, next);
  if (old.keys.length !== next.keys.length || old.keys.length === 0 || columns === null) return VALUE_ERROR;
  if (!hasUniqueKeys(old) || !hasUniqueKeys(next)) return VALUE_ERROR;
  const rows = [...(withHeader ? [headerRow(old)] : []), ...differences(old, next, columns, tolerance)];
  if (rows.length === 0) return CALC_ERROR;
  return fitsInSheet(rows.length, old.keys.length + COMPARE_HEADER.length) ? rows : NUM_ERROR;
}
