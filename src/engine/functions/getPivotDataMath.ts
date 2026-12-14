/**
 * GETPIVOTDATA's rules once its arguments are read: which value field `data_field` names, which source
 * rows the field/item pairs select among those the report filters keep (a filter field may be a pair
 * only when it keeps that one item, as Excel takes a page field), and when what they describe is no cell
 * the pivot draws (#REF!, as Excel answers). Names and items compare as GROUPBY's keys do, text without case;
 * a date field's item is its group's label. A value field shown as a share is given the rows of its total. A value
 * field shown against a base field (a running total or a difference) is #N/A: its value is not one of the source's. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, REF_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import type { PivotFunction, PivotTable, PivotFilter, DateGroup, ShowValuesAs } from "../pivotSpec";
import { cellIdentity } from "./array-functions-math";
import { filterKeeps } from "../pivotFilters";
import { dateGroupKey } from "../pivotDateKey";
import { isBaseShowValuesAs } from "../pivotOptions";

/** Excel's caption for a value field's function, as in `Sum of Sales`. */
const CAPTIONS: Readonly<Record<PivotFunction, string>> = {
  SUM: "Sum",
  COUNT: "Count Numbers",
  COUNTA: "Count",
  AVERAGE: "Average",
  MAX: "Max",
  MIN: "Min",
  PRODUCT: "Product",
  MEDIAN: "Median",
  "STDEV.S": "StdDev",
  "STDEV.P": "StdDevp",
  "VAR.S": "Var",
  "VAR.P": "Varp",
};

/** A field and the item it is held to. */
export interface PivotPair {
  field: CellValue;
  item: CellValue;
}

/** The source rows a GETPIVOTDATA call aggregates, the column of the value field, and the field's function; for a
 *  field shown as a share, how, and the rows of the total it is a share of. */
export interface PivotSelection {
  rows: number[];
  valueColumn: number;
  aggregation: PivotFunction;
  showAs: ShowValuesAs | null;
  wholeRows: number[];
}

const sameText = (a: CellValue, b: string): boolean => cellIdentity(typeof a === "number" ? String(a) : a) === cellIdentity(b);

/** Excel's caption for value field `field` taking `aggregation`: `Sum of Sales`. */
export const valueFieldCaption = (field: string, aggregation: PivotFunction): string => `${CAPTIONS[aggregation]} of ${field}`;

/** The place of the first value field whose `<label> of <name>` `dataField` is, its label given by `label`; -1 for none. */
const placeLabelled = (pivot: PivotTable, dataField: CellValue, label: (aggregation: PivotFunction) => string): number =>
  pivot.functions.findIndex((aggregation, index) => sameText(dataField, `${label(aggregation)} of ${pivot.values[index] ?? ""}`));

/** The place of the value field `dataField` names, -1 for none: by Excel's caption (`Count of Qty` is COUNTA's), then by the
 *  function's own name (`COUNT of Qty`), as two fields of one name are told apart by them, then by the name (the first such field). */
function valueFieldNamed(pivot: PivotTable, dataField: CellValue): number {
  const byCaption = placeLabelled(pivot, dataField, (aggregation) => CAPTIONS[aggregation]);
  const byFunction = byCaption >= 0 ? byCaption : placeLabelled(pivot, dataField, (aggregation) => aggregation);
  return byFunction >= 0 ? byFunction : pivot.values.findIndex((field) => sameText(dataField, field));
}

/** The header column holding `field`, the first when two do, or -1: text matched as XMATCH matches it in the pivot's formula. */
const headerColumn = (header: readonly CellValue[], field: string): number => header.findIndex((cell) => cellIdentity(cell) === cellIdentity(field));

/** Where each pair's field is among `fields`, or -1 for none. */
const placesIn = (fields: readonly string[], pairs: readonly PivotPair[]): number[] =>
  pairs.map((pair) => fields.findIndex((field) => sameText(pair.field, field))).filter((place) => place >= 0);

/** Whether `places` are the first fields of their axis, each once: the levels the pivot draws a total for. */
const isLeadingRun = (places: readonly number[]): boolean => places.toSorted((a, b) => a - b).every((place, index) => place === index);

/** Whether the pairs describe a cell the pivot draws: each field one of its row or column fields, given
 *  once, the row and the column fields each a leading run. */
function describesDrawnCell(pivot: PivotTable, pairs: readonly PivotPair[]): boolean {
  const rows = placesIn(pivot.rows, pairs);
  const columns = placesIn(pivot.columns, pairs);
  return rows.length + columns.length === pairs.length && isLeadingRun(rows) && isLeadingRun(columns);
}

/** The pivot's own name for the field a pair gives and its date group, or undefined for none of its row or column fields. */
function pivotFieldOf(pivot: PivotTable, pair: PivotPair): { field: string; group: DateGroup | null } | undefined {
  const row = pivot.rows.findIndex((field) => sameText(pair.field, field));
  if (row >= 0) return { field: pivot.rows[row] ?? "", group: pivot.rowGroups?.[row] ?? null };
  const column = pivot.columns.findIndex((field) => sameText(pair.field, field));
  return column >= 0 ? { field: pivot.columns[column] ?? "", group: pivot.columnGroups?.[column] ?? null } : undefined;
}

/** The rows of `body` (the source below its header) whose cells hold every pair's item; #REF! for a field the header lacks. */
function rowsHolding(pivot: PivotTable, header: readonly CellValue[], body: CellArray, pairs: readonly PivotPair[]): number[] | SpreadsheetError {
  const fields = pairs.map((pair) => pivotFieldOf(pivot, pair));
  const columns = fields.map((found) => headerColumn(header, found?.field ?? ""));
  if (columns.some((col) => col < 0)) return REF_ERROR;
  const keyAt = (row: readonly CellValue[], index: number): CellValue => dateGroupKey(row[columns[index] ?? -1] ?? "", fields[index]?.group ?? null);
  const holds = (row: readonly CellValue[]): boolean => pairs.every((pair, index) => cellIdentity(keyAt(row, index)) === cellIdentity(pair.item));
  return body.flatMap((row, index) => (holds(row) ? [index] : []));
}

/** The filter a pair names, or undefined. */
const filterNamed = (pivot: PivotTable, pair: PivotPair): PivotFilter | undefined => pivot.filters.find((filter) => sameText(pair.field, filter.field));

/** Whether the pairs naming filter fields are ones Excel takes: each filter once, keeping that one item alone. */
function filterPairsShown(pivot: PivotTable, pairs: readonly PivotPair[]): boolean {
  const named = pairs.flatMap((pair) => {
    const filter = filterNamed(pivot, pair);
    return filter === undefined ? [] : [{ filter, pair }];
  });
  const shown = named.every(({ filter, pair }) => filter.items.length === 1 && cellIdentity(filter.items[0] ?? "") === cellIdentity(pair.item));
  return shown && new Set(named.map(({ filter }) => filter)).size === named.length;
}

/** The rows of `body` every filter keeps; #REF! for a filter field the header lacks. */
function rowsFiltersKeep(pivot: PivotTable, header: readonly CellValue[], body: CellArray): Set<number> | SpreadsheetError {
  const columns = pivot.filters.map((filter) => headerColumn(header, filter.field));
  if (columns.some((col) => col < 0)) return REF_ERROR;
  const keeps = (row: readonly CellValue[]): boolean => pivot.filters.every((filter, index) => filterKeeps(filter, row[columns[index] ?? -1] ?? ""));
  return new Set(body.flatMap((row, index) => (keeps(row) ? [index] : [])));
}

const isRowPair = (pivot: PivotTable, pair: PivotPair): boolean => pivot.rows.some((field) => sameText(pair.field, field));

/** The pairs a share's total holds to: none for the grand total, the row fields' for a row's, the column fields' for a column's. */
function totalPairs(pivot: PivotTable, axisPairs: readonly PivotPair[], showAs: ShowValuesAs | null): PivotPair[] {
  if (showAs === "percentOfRowTotal") return axisPairs.filter((pair) => isRowPair(pivot, pair));
  if (showAs === "percentOfColumnTotal") return axisPairs.filter((pair) => !isRowPair(pivot, pair));
  return [];
}

/** The rows the axis pairs select among those the filters keep, and the rows of the total a share is of; or #REF!. */
function selectedRows(
  pivot: PivotTable,
  grid: { header: readonly CellValue[]; body: CellArray },
  pairs: readonly PivotPair[],
  showAs: ShowValuesAs | null,
): Pick<PivotSelection, "rows" | "wholeRows"> | SpreadsheetError {
  const axisPairs = pairs.filter((pair) => filterNamed(pivot, pair) === undefined);
  if (!filterPairsShown(pivot, pairs) || !describesDrawnCell(pivot, axisPairs)) return REF_ERROR;
  const rows = rowsHolding(pivot, grid.header, grid.body, axisPairs);
  const whole = rowsHolding(pivot, grid.header, grid.body, totalPairs(pivot, axisPairs, showAs));
  const kept = rowsFiltersKeep(pivot, grid.header, grid.body);
  if (isSpreadsheetErrorValue(rows) || isSpreadsheetErrorValue(whole) || isSpreadsheetErrorValue(kept)) return REF_ERROR;
  return { rows: rows.filter((row) => kept.has(row)), wholeRows: whole.filter((row) => kept.has(row)) };
}

/** What `dataField` and `pairs` select from the pivot's source `grid` (its header row first), or #REF!. */
export function pivotSelection(pivot: PivotTable, grid: CellArray, dataField: CellValue, pairs: readonly PivotPair[]): PivotSelection | SpreadsheetError {
  const [header = [], ...body] = grid;
  const place = valueFieldNamed(pivot, dataField);
  const valueColumn = place < 0 ? -1 : headerColumn(header, pivot.values[place] ?? "");
  const aggregation = pivot.functions[place];
  if (valueColumn < 0 || aggregation === undefined) return REF_ERROR;
  const showAs = pivot.showAs?.[place] ?? null;
  if (isBaseShowValuesAs(showAs)) return NA_ERROR;
  const selected = selectedRows(pivot, { header, body }, pairs, showAs);
  if (isSpreadsheetErrorValue(selected)) return selected;
  return selected.rows.length === 0 ? REF_ERROR : { ...selected, valueColumn, aggregation, showAs };
}
