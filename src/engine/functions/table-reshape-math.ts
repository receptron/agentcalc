/**
 * The rules of DROPDUPLICATES, DUPLICATED, DROPNA, MELT and EXPLODE, as pandas' `drop_duplicates`,
 * `duplicated`, `dropna`, `melt` and `explode` compute them. Cells
 * compare as pandas compares them: text by its exact characters, so "A" and "a" differ, and a number
 * never equals text. A logical never equals a number either, as in every spreadsheet function, where
 * Python's pandas finds True equal to 1.
 */

import { CALC_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { isMissing } from "./series-fill-math";

/** Which of a set of duplicate rows DROPDUPLICATES keeps: pandas `keep="first"`, `"last"` or `False`. */
export type KeepChoice = "first" | "last" | "none";
export const KEEP_CHOICES: readonly KeepChoice[] = ["first", "last", "none"];

export const isKeepChoice = (name: string): name is KeepChoice => KEEP_CHOICES.some((choice) => choice === name);

/** A cell's identity as pandas compares it: exact text, and the type kept apart from the value. */
export const exactIdentity = (cell: CellValue): string => (isSpreadsheetErrorValue(cell) ? `e:${cell.code}` : `${typeof cell}:${String(cell)}`);

/** The identity of a row on the chosen 0-based columns. */
const rowIdentity = (row: readonly CellValue[], columns: readonly number[]): string =>
  JSON.stringify(columns.map((column) => exactIdentity(row[column] ?? "")));

/** Whether the row at each index is the one kept among those sharing its identity. */
function keptFlags(identities: readonly string[], keep: KeepChoice): boolean[] {
  const first = new Map<string, number>();
  const last = new Map<string, number>();
  identities.forEach((identity, index) => {
    if (!first.has(identity)) first.set(identity, index);
    last.set(identity, index);
  });
  return identities.map((identity, index) => {
    if (keep === "first") return first.get(identity) === index;
    if (keep === "last") return last.get(identity) === index;
    return first.get(identity) === last.get(identity);
  });
}

/** pandas `drop_duplicates(subset, keep)`: the rows, in order, that are kept on the 0-based `columns`.
 *  No row kept is #CALC!, as an empty array is. */
export function withoutDuplicates(rows: CellArray, columns: readonly number[], keep: KeepChoice): CellArray | SpreadsheetError {
  const flags = keptFlags(
    rows.map((row) => rowIdentity(row, columns)),
    keep,
  );
  const kept = rows.filter((_row, index) => flags[index]);
  return kept.length === 0 ? CALC_ERROR : kept;
}

/** pandas `duplicated(subset, keep)`: whether each row repeats another on the 0-based `columns`, every
 *  one of a set but the first ("first"), but the last ("last"), or all of them ("none", keep=False). */
export const duplicatedFlags = (rows: CellArray, columns: readonly number[], keep: KeepChoice): boolean[] =>
  keptFlags(
    rows.map((row) => rowIdentity(row, columns)),
    keep,
  ).map((kept) => !kept);

/** Which rows DROPNA drops: pandas `how="any"` (a missing cell among the columns) or `"all"` (only missing ones). */
export type MissingHow = "any" | "all";
export const MISSING_HOWS: readonly MissingHow[] = ["any", "all"];

export const isMissingHow = (name: string): name is MissingHow => MISSING_HOWS.some((how) => how === name);

/** pandas `dropna(subset, how)`: the rows, in order, kept on the 0-based `columns`. A blank or #N/A is
 *  missing, as FILLNA reads it (pandas' NaN). No row kept is #CALC!, as an empty array is. */
export function withoutMissing(rows: CellArray, columns: readonly number[], how: MissingHow): CellArray | SpreadsheetError {
  const missing = (row: readonly CellValue[]): boolean[] => columns.map((column) => isMissing(row[column] ?? ""));
  const dropped = (row: readonly CellValue[]): boolean => (how === "any" ? missing(row).includes(true) : missing(row).every(Boolean));
  const kept = rows.filter((row) => !dropped(row));
  return kept.length === 0 ? CALC_ERROR : kept;
}

/** MELT's names for its two new columns, pandas' `var_name` and `value_name`. */
export interface MeltNames {
  variable: CellValue;
  value: CellValue;
}

/** pandas `melt(id_vars, var_name, value_name)`: the header row, then for each column that is not an
 *  id (in order) every body row's ids, that column's header and its cell. */
export function melted(header: readonly CellValue[], body: CellArray, idColumns: readonly number[], names: MeltNames): CellArray {
  const valueColumns = header.map((_cell, column) => column).filter((column) => !idColumns.includes(column));
  const ids = (row: readonly CellValue[]): CellValue[] => idColumns.map((column) => row[column] ?? "");
  const stacked = valueColumns.flatMap((column) => body.map((row) => [...ids(row), header[column] ?? "", row[column] ?? ""]));
  return [[...ids(header), names.variable, names.value], ...stacked];
}

/** EXPLODE's items of one cell: text cut by `split`, one blank when no item is left; anything else
 *  (a number, a logical, an error) whole, as pandas explodes a scalar. */
export function explodedItems(cell: CellValue, split: (text: string) => string[]): CellValue[] {
  if (typeof cell !== "string") return [cell];
  const items = split(cell);
  return items.length === 0 ? [""] : items;
}

/** pandas `explode` after `str.split`: each row once per item `items` gives it (the items of its cell
 *  in the 0-based `column`), the other cells repeated, rows in order. */
export const exploded = (rows: CellArray, column: number, items: readonly (readonly CellValue[])[]): CellArray =>
  rows.flatMap((row, index) => (items[index] ?? []).map((item) => row.map((cell, at) => (at === column ? item : cell))));
