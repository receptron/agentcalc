/**
 * A pivot's report filters, as Excel's PivotTable "Filters" area holds them: a field and the items kept
 * (all when none are named). Read from the tool's `filters`, written into the pivot's formula as the
 * filter_array PIVOTBY / GROUPBY take, and shown above the table as Excel shows them, labelled as ja-JP
 * Excel labels them (as groupByLabels.ts does for totals). Pure.
 */

import { isRecord } from "./guards";
import { cellIdentity } from "./functions/array-functions-math";
import type { CellValue } from "./types";

/** An item a filter keeps: as a source cell holds it. */
export type PivotItem = string | number | boolean;

export interface PivotFilter {
  field: string;
  /** The items kept; empty when every item is. */
  items: PivotItem[];
}

/** The label of a filter keeping every item. */
export const ALL_ITEMS_LABEL = "(すべて)";
/** The label of a filter keeping several items. */
export const SEVERAL_ITEMS_LABEL = "(複数のアイテム)";

const isItem = (value: unknown): value is PivotItem => typeof value === "string" || typeof value === "number" || typeof value === "boolean";

/** A filter `{field, items?}`, or why it cannot be read. */
function filterOf(raw: unknown): PivotFilter | string {
  if (!isRecord(raw) || typeof raw["field"] !== "string" || raw["field"].trim() === "") return '"filters" holds an entry that is no {"field", "items"}';
  const items = raw["items"] ?? [];
  const named = raw["items"] !== undefined;
  if (!Array.isArray(items) || !items.every(isItem) || (named && items.length === 0))
    return '"items" must list the items a filter keeps (text, numbers or TRUE / FALSE), or be left out';
  return { field: raw["field"].trim(), items };
}

/** A pivot's filters, or why they cannot be read; `placed` are its row and column fields, which a filter may not repeat. */
export function readPivotFilters(raw: unknown, placed: readonly string[]): PivotFilter[] | string {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return '"filters" must be a list of {"field", "items"}';
  const filters = raw.map(filterOf);
  const problem = filters.find((filter): filter is string => typeof filter === "string");
  if (problem !== undefined) return problem;
  const read = filters.filter((filter): filter is PivotFilter => typeof filter !== "string");
  const fields = [...placed, ...read.map((filter) => filter.field)].map(cellIdentity);
  return new Set(fields).size === fields.length ? read : "a field may be in one of rows, columns and filters, once";
}

/** An item as a formula constant. */
const itemConstant = (item: PivotItem): string => {
  if (typeof item === "string") return `"${item.replaceAll('"', '""')}"`;
  return typeof item === "boolean" ? String(item).toUpperCase() : String(item);
};

/** The label a filter shows beside its field. */
export const filterLabel = (filter: PivotFilter): PivotItem => {
  if (filter.items.length === 0) return ALL_ITEMS_LABEL;
  return filter.items.length === 1 ? (filter.items[0] ?? ALL_ITEMS_LABEL) : SEVERAL_ITEMS_LABEL;
};

/** Whether the filter keeps a source cell's value: every item when none are named, else one named (matched as GROUPBY keys are). */
export const filterKeeps = (filter: PivotFilter, value: CellValue): boolean =>
  filter.items.length === 0 || filter.items.some((item) => cellIdentity(item) === cellIdentity(value));

/** The filter_array over `source` (bound with its header `header`): 1 for a row every filter keeps, 0 otherwise. */
export function filterArray(filters: readonly PivotFilter[], source: string, header: string): string {
  const kept = filters.filter((filter) => filter.items.length > 0);
  if (kept.length === 0) return "";
  const column = (filter: PivotFilter): string => `CHOOSECOLS(${source},XMATCH(${itemConstant(filter.field)},${header},0))`;
  return kept.map((filter) => `ISNUMBER(XMATCH(${column(filter)},{${filter.items.map(itemConstant).join(",")}},0))`).join("*");
}

/** The rows shown above the table, as an array constant: each filter's field and label. */
export const filterRows = (filters: readonly PivotFilter[]): string =>
  `{${filters.map((filter) => `${itemConstant(filter.field)},${itemConstant(filterLabel(filter))}`).join(";")}}`;
