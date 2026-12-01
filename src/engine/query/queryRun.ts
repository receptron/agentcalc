/**
 * A parsed QUERY query run over a typed table: where, then group by (groups in key order) and pivot,
 * then order by (nulls first, ties in their order), offset and limit, and the header row: a label,
 * else the column's header, else `sum Header` for an aggregate, as Google Sheets writes them.
 */

import { checkCondition, compareValues, holds } from "./queryConditions";
import type { AggregateName, ParsedQuery, QueryValue, SelectItem } from "./queryParse";
import { failQuery } from "./queryTokens";
import type { TypedColumn, TypedTable } from "./queryTable";

export interface QueryAnswer {
  header: string[];
  rows: QueryValue[][];
}

/** One column of the answer: what it shows, and for a pivot, the pivot value it is for. */
interface AnswerColumn {
  item: SelectItem;
  pivot?: { value: QueryValue; aggregates: number };
}

/** One row of the answer, and how it reads an `order by` item. */
interface AnswerRecord {
  cells: QueryValue[];
  valueOf: (item: SelectItem) => QueryValue;
}

function columnIndex(table: TypedTable, id: string): number {
  const index = table.columns.findIndex((column) => column.id === id);
  return index >= 0 ? index : failQuery(`no column ${id}`);
}

const columnOf = (table: TypedTable, id: string): TypedColumn => table.columns[columnIndex(table, id)] ?? failQuery(`no column ${id}`);

const sameItem = (left: SelectItem, right: SelectItem): boolean =>
  left.kind === right.kind && left.id === right.id && (left.kind === "column" || (right.kind === "aggregate" && left.name === right.name));

/** Fails for a column the data does not have, or a sum or average over a column that is not numbers. */
function checkItem(table: TypedTable, item: SelectItem): void {
  const { type } = columnOf(table, item.id);
  if (item.kind === "aggregate" && (item.name === "sum" || item.name === "avg") && type !== "number") failQuery(`${item.name} needs numbers`);
}

function aggregate(name: AggregateName, values: QueryValue[]): QueryValue {
  const present = values.filter((value) => value !== null);
  if (name === "count") return present.length;
  if (present.length === 0) return null;
  const numbers = present.filter((value) => typeof value === "number");
  const total = numbers.reduce((sum, value) => sum + value, 0);
  if (name === "sum") return total;
  if (name === "avg") return total / numbers.length;
  const direction = name === "max" ? 1 : -1;
  return present.reduce((best, value) => (direction * compareValues(value, best) > 0 ? value : best));
}

const selectedItems = (query: ParsedQuery, table: TypedTable): SelectItem[] =>
  query.select === "all" ? table.columns.map((column): SelectItem => ({ kind: "column", id: column.id })) : query.select;

/** The answer of a query that neither groups nor aggregates: the selected columns of each row. */
function plainRecords(query: ParsedQuery, table: TypedTable, rows: QueryValue[][]): { columns: AnswerColumn[]; records: AnswerRecord[] } {
  const items = selectedItems(query, table);
  if (query.orderBy.some(({ item }) => item.kind === "aggregate")) failQuery("an aggregate needs grouping");
  const records = rows.map((row): AnswerRecord => {
    const valueOf = (item: SelectItem): QueryValue => row[columnIndex(table, item.id)] ?? null;
    return { cells: items.map(valueOf), valueOf };
  });
  return { columns: items.map((item) => ({ item })), records };
}

interface Group {
  key: QueryValue[];
  rows: QueryValue[][];
}

/** The groups of `rows` by the `keyColumns`, in key order; one group of every row when there are none. */
function groupsOf(rows: QueryValue[][], keyColumns: number[]): Group[] {
  if (keyColumns.length === 0) return [{ key: [], rows }];
  const byKey = new Map<string, Group>();
  rows.forEach((row) => {
    const key = keyColumns.map((col) => row[col] ?? null);
    const identity = JSON.stringify(key);
    const group = byKey.get(identity) ?? { key, rows: [] };
    group.rows.push(row);
    byKey.set(identity, group);
  });
  const compareKeys = (left: Group, right: Group): number =>
    left.key.map((value, at) => compareValues(value, right.key[at] ?? null)).find((order) => order !== 0) ?? 0;
  return Array.from(byKey.values()).sort(compareKeys);
}

/** Fails for a grouped query Google's language would refuse. */
function checkGrouping(query: ParsedQuery, items: SelectItem[]): void {
  if (query.select === "all") failQuery("select * cannot group");
  if (query.pivot.length > 1) failQuery("one pivot column is supported");
  const columns = items.filter((item) => item.kind === "column").map((item) => item.id);
  if (!columns.every((id) => query.groupBy.includes(id))) failQuery("a selected column must be grouped");
  if (query.pivot.some((id) => query.groupBy.includes(id) || columns.includes(id))) failQuery("a pivot column is neither grouped nor selected");
  if (!query.orderBy.every(({ item }) => item.kind === "aggregate" || query.groupBy.includes(item.id))) failQuery("an ordered column must be grouped");
  const [pivotId] = query.pivot;
  if (pivotId === undefined) return;
  if (!items.some((item) => item.kind === "aggregate")) failQuery("a pivot needs an aggregate");
  if (query.orderBy.some(({ item }) => item.kind === "aggregate")) failQuery("a pivot orders by grouped columns");
}

/** The distinct values of a column over `rows`, in order. */
function distinctValues(rows: QueryValue[][], col: number): QueryValue[] {
  const values = new Map(rows.map((row) => [JSON.stringify(row[col] ?? null), row[col] ?? null]));
  return Array.from(values.values()).sort(compareValues);
}

/** The columns of a grouped answer: each selected item, or with a pivot the grouped columns and then,
 *  for each aggregate, a column per pivot value (Google's order). */
function groupedColumns(query: ParsedQuery, table: TypedTable, items: SelectItem[], rows: QueryValue[][]): AnswerColumn[] {
  const [pivotId] = query.pivot;
  if (pivotId === undefined) return items.map((item) => ({ item }));
  const aggregates = items.filter((item) => item.kind === "aggregate");
  const pivots = distinctValues(rows, columnIndex(table, pivotId));
  const grouped = items.filter((item) => item.kind === "column").map((item): AnswerColumn => ({ item }));
  return [...grouped, ...aggregates.flatMap((item) => pivots.map((value): AnswerColumn => ({ item, pivot: { value, aggregates: aggregates.length } })))];
}

/** A group's value for an answer column: its key, or an aggregate over its rows (those with the
 *  column's pivot value, for a pivot). */
function groupValue(query: ParsedQuery, table: TypedTable, group: Group, column: AnswerColumn): QueryValue {
  const { item } = column;
  if (item.kind === "column") return group.key[query.groupBy.indexOf(item.id)] ?? null;
  const pivotCol = query.pivot[0] === undefined ? -1 : columnIndex(table, query.pivot[0]);
  const rows = column.pivot ? group.rows.filter((row) => compareValues(row[pivotCol] ?? null, column.pivot?.value ?? null) === 0) : group.rows;
  if (column.pivot && rows.length === 0) return null;
  return aggregate(
    item.name,
    rows.map((row) => row[columnIndex(table, item.id)] ?? null),
  );
}

function groupedRecords(query: ParsedQuery, table: TypedTable, rows: QueryValue[][]): { columns: AnswerColumn[]; records: AnswerRecord[] } {
  const items = selectedItems(query, table);
  checkGrouping(query, items);
  const columns = groupedColumns(query, table, items, rows);
  const records = groupsOf(
    rows,
    query.groupBy.map((id) => columnIndex(table, id)),
  ).map((group): AnswerRecord => ({
    cells: columns.map((column) => groupValue(query, table, group, column)),
    valueOf: (item) => groupValue(query, table, group, { item }),
  }));
  return { columns, records };
}

function ordered(records: AnswerRecord[], orderBy: ParsedQuery["orderBy"]): AnswerRecord[] {
  const compare = (left: AnswerRecord, right: AnswerRecord): number =>
    orderBy.map(({ item, descending }) => (descending ? -1 : 1) * compareValues(left.valueOf(item), right.valueOf(item))).find((order) => order !== 0) ?? 0;
  return records.toSorted(compare);
}

/** The header of an answer column: its label, else the column's header, `sum Header` for an
 *  aggregate; for a pivot, the pivot value, followed by that when there are several aggregates or a label. */
function headerOf(query: ParsedQuery, table: TypedTable, column: AnswerColumn): string {
  const { item } = column;
  const label = query.labels.find((entry) => sameItem(entry.item, item))?.text;
  const own = columnOf(table, item.id).header;
  const named = label ?? (item.kind === "aggregate" ? `${item.name} ${own}`.trim() : own);
  if (!column.pivot) return named;
  const value = column.pivot.value === null ? "" : String(column.pivot.value);
  return column.pivot.aggregates === 1 && label === undefined ? value : `${value} ${named}`.trim();
}

/** Every item a query names is a column of the data, of a type its use allows. */
function checkQuery(query: ParsedQuery, table: TypedTable): void {
  const named = [...selectedItems(query, table), ...query.orderBy.map(({ item }) => item), ...query.labels.map(({ item }) => item)];
  named.forEach((item) => checkItem(table, item));
  [...query.groupBy, ...query.pivot].forEach((id) => columnIndex(table, id));
  if (query.where) checkCondition(query.where, (id) => columnOf(table, id).type);
  const shown = selectedItems(query, table);
  if (!query.labels.every(({ item }) => shown.some((other) => sameItem(other, item)))) failQuery("a label is for a selected column");
}

/** The answer of `query` over `table`; fails (QueryFailure) for a query that cannot run on it. */
export function runQuery(query: ParsedQuery, table: TypedTable): QueryAnswer {
  checkQuery(query, table);
  const where = query.where;
  const rows = where ? table.rows.filter((row) => holds(where, (id) => row[columnIndex(table, id)] ?? null)) : table.rows;
  const grouping = query.groupBy.length > 0 || query.pivot.length > 0 || selectedItems(query, table).some((item) => item.kind === "aggregate");
  const { columns, records } = grouping ? groupedRecords(query, table, rows) : plainRecords(query, table, rows);
  const page = ordered(records, query.orderBy).slice(query.offset);
  const shown = query.limit === null ? page : page.slice(0, query.limit);
  return { header: columns.map((column) => headerOf(query, table, column)), rows: shown.map((record) => record.cells) };
}
