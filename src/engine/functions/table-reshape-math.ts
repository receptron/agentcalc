/**
 * The rules of DROPDUPLICATES and MELT, as pandas' `drop_duplicates` and `melt` compute them. Cells
 * compare as pandas compares them: text by its exact characters, so "A" and "a" differ, and a number
 * never equals text. A logical never equals a number either, as in every spreadsheet function, where
 * Python's pandas finds True equal to 1.
 */

import { CALC_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";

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
