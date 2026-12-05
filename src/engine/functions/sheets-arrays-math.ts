/**
 * Google Sheets' SORTN, FLATTEN and COUNTUNIQUE over values already read.
 */

import { NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { cellIdentity, compareForSort } from "./array-functions-math";

type TableResult = CellArray | SpreadsheetError;

/** SORTN's display_ties_mode. */
export const TIES: Readonly<Record<"FIRST_N" | "WITH_TIES" | "DISTINCT" | "ALL_OF_FIRST_N", number>> = {
  FIRST_N: 0,
  WITH_TIES: 1,
  DISTINCT: 2,
  ALL_OF_FIRST_N: 3,
};
const TIES_MODES: readonly number[] = Object.values(TIES);

/** One sort key: the value each row is ordered by, and whether ascending. */
export interface SortnKey {
  values: CellValue[];
  ascending: boolean;
}

// Sheets puts empty cells after every value whichever way it sorts; errors stay last of all.
const VALUE_PLACE = 0;
const BLANK_PLACE = 1;
const ERROR_PLACE = 2;
const placeOf = (cell: CellValue): number => (isSpreadsheetErrorValue(cell) ? ERROR_PLACE : cell === "" ? BLANK_PLACE : VALUE_PLACE);

/** Two key cells in SORTN's order: values by Excel's sort order in the given direction, then blanks, then errors. */
export function compareSortnCells(left: CellValue, right: CellValue, ascending: boolean): number {
  const [leftPlace, rightPlace] = [placeOf(left), placeOf(right)];
  if (leftPlace !== rightPlace) return leftPlace - rightPlace;
  return leftPlace === VALUE_PLACE ? compareForSort(left, right, ascending ? 1 : -1) : 0;
}

/** The row positions in key order, ties kept in their original order. */
function sortedPositions(height: number, keys: SortnKey[]): number[] {
  const byKeys = (left: number, right: number): number =>
    keys.reduce((decided, { values, ascending }) => decided || compareSortnCells(values[left] ?? "", values[right] ?? "", ascending), 0);
  return Array.from({ length: height }, (_, index) => index).toSorted(byKeys);
}

/** Which positions mode `ties` keeps of the sorted ones, two rows being duplicates when their keys are equal. */
function keptPositions(sorted: number[], n: number, ties: number, keyOf: (position: number) => string): number[] {
  const distinctKeys = [...new Set(sorted.map(keyOf))];
  if (ties === TIES.DISTINCT) return distinctKeys.slice(0, n).map((key) => sorted.find((position) => keyOf(position) === key) ?? 0);
  if (ties === TIES.ALL_OF_FIRST_N) {
    const firstKeys = new Set(distinctKeys.slice(0, n));
    return sorted.filter((position) => firstKeys.has(keyOf(position)));
  }
  const first = sorted.slice(0, n);
  const last = first.at(-1);
  if (ties !== TIES.WITH_TIES || last === undefined) return first;
  return [...first, ...sorted.slice(n).filter((position) => keyOf(position) === keyOf(last))];
}

/** SORTN: the first n rows by the keys under the ties mode. n below 1 or a mode outside 0–3 is #NUM!. */
export function sortN(rows: CellArray, n: number, ties: number, keys: SortnKey[]): TableResult {
  const count = Math.trunc(n);
  if (count < 1 || !TIES_MODES.includes(ties)) return NUM_ERROR;
  const keyOf = (position: number): string => JSON.stringify(keys.map(({ values }) => cellIdentity(values[position] ?? "")));
  return keptPositions(sortedPositions(rows.length, keys), count, ties, keyOf).map((position) => rows[position] ?? []);
}

/** The keys SORTN uses when no sort column is given: every column, ascending, the first deciding. */
export function everyColumnAscending(rows: CellArray): SortnKey[] {
  const width = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  return Array.from({ length: width }, (_, column) => ({ values: rows.map((row) => row[column] ?? ""), ascending: true }));
}

/** FLATTEN: every cell of every table, row by row, as one column. */
export const flattened = (tables: CellArray[]): CellArray => tables.flatMap((table) => table.flat()).map((cell) => [cell]);

/** Whether a cell is left out of COUNTUNIQUE: a blank cell, read as empty text. */
const isBlankCell = (cell: CellValue): boolean => cell === "";

/** COUNTUNIQUE: how many distinct values, blanks left out, text compared without regard to case; the first error is the answer. */
export function countUnique(cells: CellValue[]): number | SpreadsheetError {
  const failed = cells.find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell));
  if (failed) return failed;
  return new Set(cells.filter((cell) => !isBlankCell(cell)).map(cellIdentity)).size;
}
