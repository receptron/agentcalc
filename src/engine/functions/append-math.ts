/**
 * The rules of APPEND: tables stacked by header name as pandas' `concat(join=, ignore_index=True)`
 * stacks data frames. Each table is a header row then its rows.
 */

import { CALC_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { exactIdentity } from "./table-reshape-math";

export const APPEND_JOINS = ["outer", "inner"] as const;
export type AppendJoin = (typeof APPEND_JOINS)[number];

const headerOf = (table: CellArray): CellValue[] => table[0] ?? [];
const namesOf = (table: CellArray): string[] => headerOf(table).map(exactIdentity);
const repeatsAName = (names: readonly string[]): boolean => new Set(names).size < names.length;

/** Whether every table has the first one's header row, name for name. */
function sameHeaders(tables: readonly CellArray[]): boolean {
  const first = namesOf(tables[0] ?? []);
  return tables.every((table) => {
    const names = namesOf(table);
    return names.length === first.length && names.every((name, index) => name === first[index]);
  });
}

/** The answer's header cells: every name in first-seen order (outer), or the first table's names all tables have (inner). */
function joinedHeader(tables: readonly CellArray[], join: AppendJoin): CellValue[] {
  if (join === "inner") return headerOf(tables[0] ?? []).filter((cell) => tables.every((table) => namesOf(table).includes(exactIdentity(cell))));
  const seen = new Map<string, CellValue>();
  tables.forEach((table) => headerOf(table).forEach((cell) => seen.has(exactIdentity(cell)) || seen.set(exactIdentity(cell), cell)));
  return [...seen.values()];
}

/** A table's rows laid under the header: each column from the table's column of that name, blank where it has none. */
function rowsUnder(header: readonly CellValue[], table: CellArray): CellArray {
  const names = namesOf(table);
  const sources = header.map((cell) => names.indexOf(exactIdentity(cell)));
  return table.slice(1).map((row) => sources.map((source) => (source < 0 ? "" : (row[source] ?? ""))));
}

/** pd.concat(tables, join=join, ignore_index=True), the header row first. */
export function appended(tables: readonly CellArray[], join: AppendJoin): CellArray | SpreadsheetError {
  if (sameHeaders(tables)) return [headerOf(tables[0] ?? []), ...tables.flatMap((table) => table.slice(1))];
  if (tables.some((table) => repeatsAName(namesOf(table)))) return VALUE_ERROR;
  const header = joinedHeader(tables, join);
  if (header.length === 0) return CALC_ERROR;
  return [header, ...tables.flatMap((table) => rowsUnder(header, table))];
}
