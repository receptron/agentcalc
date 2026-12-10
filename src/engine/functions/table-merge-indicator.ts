/**
 * MERGE's indicator, as pandas' `merge(indicator=)`: a last column saying where each row came from.
 */

import { VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import type { Read } from "./table-args";
import type { Pair } from "./table-merge-math";

/** pandas' name for the column when indicator is True. */
export const PANDAS_INDICATOR = "_merge";

export type RowSource = "left_only" | "right_only" | "both";

/** Where a row of the join came from: pandas' `left_only`, `right_only` or `both`. */
export function rowSource([left, right]: Pair): RowSource {
  if (left === null) return "right_only";
  return right === null ? "left_only" : "both";
}

/** The indicator column's name, or null for none: TRUE (or a number but 0, as a sheet's flag) is
 *  `_merge`, text is that name, FALSE, 0, "" and a blank element are none. pandas takes only a logical or text. */
export function indicatorName(value: CellValue): Read<string | null> {
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "string") return value === "" ? null : value;
  if (typeof value === "boolean" || typeof value === "number") return value ? PANDAS_INDICATOR : null;
  return null;
}

/** `table` (header, then a row per pair) with the indicator column `name` last. A name a table's header
 *  has is #VALUE!, as pandas refuses it; so is a name a suffix made, which pandas would overwrite. */
export function withIndicator(table: CellArray, pairs: readonly Pair[], name: string, inputHeaders: readonly CellValue[]): CellArray | SpreadsheetError {
  const [header = [], ...rows] = table;
  if (header.includes(name) || inputHeaders.includes(name)) return VALUE_ERROR;
  return [[...header, name], ...pairs.map((pair, at) => [...(rows[at] ?? []), rowSource(pair)])];
}
