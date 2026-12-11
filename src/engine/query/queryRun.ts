/**
 * A parsed QUERY query run over a typed table: where, then group by (groups in key order) and pivot,
 * then order by (nulls first, ties in their order), offset and limit, and the header row: a label,
 * else the column's header, else `sum Header` for an aggregate, as Google Sheets writes them. Each
 * item is an expression; in a grouped query it is read from the group's keys and aggregations.
 */

import { checkCondition, compareValues, holds, valueOf as rowValueOf } from "./queryConditions";
import type { AggregateName, ParsedQuery, QueryValue, SelectItem } from "./queryParse";
import { evaluated, expressionHeader, expressionType, hasAggregate, sameExpression, type Expression, type PartValue } from "./queryExpressions";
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

/** Fails for a column the data does not have, or a function or operator given a type it does not take. */
function checkItem(table: TypedTable, item: Expression): void {
  expressionType(item, (id) => columnOf(table, id).type);
}

/** A row's value of an item; `now` is now()'s serial. */
const rowValue = (table: TypedTable, row: QueryValue[], item: Expression, now: number): QueryValue =>
  rowValueOf(item, (id) => row[columnIndex(table, id)] ?? null, now);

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

/** The answer of a query that neither groups nor aggregates: the selected items of each row. */
function plainRecords(query: ParsedQuery, table: TypedTable, rows: QueryValue[][], now: number): { columns: AnswerColumn[]; records: AnswerRecord[] } {
  const items = selectedItems(query, table);
  if (query.orderBy.some(({ item }) => hasAggregate(item))) failQuery("an aggregate needs grouping");
  const records = rows.map((row): AnswerRecord => {
    const valueOf = (item: SelectItem): QueryValue => rowValue(table, row, item, now);
    return { cells: items.map(valueOf), valueOf };
  });
  return { columns: items.map((item) => ({ item })), records };
}

interface Group {
  key: QueryValue[];
  rows: QueryValue[][];
}

/** The groups of `rows` by the values of `keys`, in key order; one group of every row when there are none. */
function groupsOf(rows: QueryValue[][], keys: readonly ((row: QueryValue[]) => QueryValue)[]): Group[] {
  if (keys.length === 0) return [{ key: [], rows }];
  const byKey = new Map<string, Group>();
  rows.forEach((row) => {
    const key = keys.map((keyOf) => keyOf(row));
    const identity = JSON.stringify(key);
    const group = byKey.get(identity) ?? { key, rows: [] };
    group.rows.push(row);
    byKey.set(identity, group);
  });
  const compareKeys = (left: Group, right: Group): number =>
    left.key.map((value, at) => compareValues(value, right.key[at] ?? null)).find((order) => order !== 0) ?? 0;
  return Array.from(byKey.values()).toSorted(compareKeys);
}

const isGrouped = (query: ParsedQuery, item: Expression): boolean => query.groupBy.some((key) => sameExpression(key, item));

/** Whether a grouped query can read the item: a group key, an aggregation, a literal, or made of those. */
function readsGroups(query: ParsedQuery, item: Expression): boolean {
  if (isGrouped(query, item) || item.kind === "aggregate" || item.kind === "literal") return true;
  if (item.kind === "scalar") return item.args.every((arg) => readsGroups(query, arg));
  return item.kind === "arithmetic" && readsGroups(query, item.left) && readsGroups(query, item.right);
}

/** Fails for a grouped query Google's language would refuse. */
function checkGrouping(query: ParsedQuery, items: SelectItem[]): void {
  if (query.pivot.length > 1) failQuery("one pivot column is supported");
  if (!items.every((item) => readsGroups(query, item))) failQuery("a selected column must be grouped");
  const plain = items.filter((item) => !hasAggregate(item));
  if (query.pivot.some((pivot) => isGrouped(query, pivot) || plain.some((item) => sameExpression(item, pivot))))
    failQuery("a pivot column is neither grouped nor selected");
  if (!query.orderBy.every(({ item }) => readsGroups(query, item))) failQuery("an ordered column must be grouped");
  if (query.pivot.length === 0) return;
  if (!items.some(hasAggregate)) failQuery("a pivot needs an aggregate");
  if (query.orderBy.some(({ item }) => hasAggregate(item))) failQuery("a pivot orders by grouped columns");
}

/** The distinct values of `valueOf` over `rows`, in order. */
function distinctValues(rows: QueryValue[][], valueOf: (row: QueryValue[]) => QueryValue): QueryValue[] {
  const values = new Map(rows.map((row) => [JSON.stringify(valueOf(row)), valueOf(row)]));
  return Array.from(values.values()).toSorted(compareValues);
}

/** How a grouped query reads each row: its keys, its pivot value, and the time now() gives. */
interface GroupReading {
  query: ParsedQuery;
  table: TypedTable;
  now: number;
  pivotOf: ((row: QueryValue[]) => QueryValue) | null;
}

/** The columns of a grouped answer: each selected item, or with a pivot the items without an aggregation and then,
 *  for each with one, a column per pivot value (Google's order). */
function groupedColumns(reading: GroupReading, items: SelectItem[], rows: QueryValue[][]): AnswerColumn[] {
  const { pivotOf } = reading;
  if (pivotOf === null) return items.map((item) => ({ item }));
  const aggregates = items.filter(hasAggregate);
  const pivots = distinctValues(rows, pivotOf);
  const grouped = items.filter((item) => !hasAggregate(item)).map((item): AnswerColumn => ({ item }));
  return [...grouped, ...aggregates.flatMap((item) => pivots.map((value): AnswerColumn => ({ item, pivot: { value, aggregates: aggregates.length } })))];
}

/** What a group's keys and aggregations over `rows` are worth, for evaluated(). */
function groupParts(reading: GroupReading, group: Group, rows: QueryValue[][]): PartValue {
  const { query, table } = reading;
  return (part) => {
    const key = query.groupBy.findIndex((each) => sameExpression(each, part));
    if (key >= 0) return group.key[key] ?? null;
    if (part.kind !== "aggregate") return undefined;
    return aggregate(
      part.name,
      rows.map((row) => row[columnIndex(table, part.id)] ?? null),
    );
  };
}

/** A group's value for an answer column, read over its rows (those with the column's pivot value, for a pivot). */
function groupValue(reading: GroupReading, group: Group, column: AnswerColumn): QueryValue {
  const { pivotOf } = reading;
  const pivoted = column.pivot;
  const rows = pivoted && pivotOf ? group.rows.filter((row) => compareValues(pivotOf(row), pivoted.value) === 0) : group.rows;
  if (pivoted && rows.length === 0) return null;
  return evaluated(column.item, groupParts(reading, group, rows), reading.now);
}

function groupedRecords(query: ParsedQuery, table: TypedTable, rows: QueryValue[][], now: number): { columns: AnswerColumn[]; records: AnswerRecord[] } {
  const items = selectedItems(query, table);
  checkGrouping(query, items);
  const [pivot] = query.pivot;
  const reading: GroupReading = { query, table, now, pivotOf: pivot === undefined ? null : (row) => rowValue(table, row, pivot, now) };
  const columns = groupedColumns(reading, items, rows);
  const keys = query.groupBy.map((key) => (row: QueryValue[]) => rowValue(table, row, key, now));
  const records = groupsOf(rows, keys).map((group): AnswerRecord => ({
    cells: columns.map((column) => groupValue(reading, group, column)),
    valueOf: (item) => groupValue(reading, group, { item }),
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
  const label = query.labels.find((entry) => sameExpression(entry.item, item))?.text;
  const named = label ?? expressionHeader(item, (id) => columnOf(table, id).header);
  if (!column.pivot) return named;
  const value = column.pivot.value === null ? "" : String(column.pivot.value);
  return column.pivot.aggregates === 1 && label === undefined ? value : `${value} ${named}`.trim();
}

/** Every item a query names reads columns of the data, with the types its functions and operators take. */
function checkQuery(query: ParsedQuery, table: TypedTable): void {
  const shown = selectedItems(query, table);
  const described = [...query.labels, ...query.formats].map(({ item }) => item);
  [...shown, ...query.orderBy.map(({ item }) => item), ...described, ...query.groupBy, ...query.pivot].forEach((item) => checkItem(table, item));
  if (query.where) checkCondition(query.where, (id) => columnOf(table, id).type);
  if (!described.every((item) => shown.some((other) => sameExpression(other, item)))) failQuery("a label or format is for a selected column");
}

/** The answer of `query` over `table`, `now` the serial now() gives; fails (QueryFailure) for a query that cannot run
 *  on it. A format clause leaves the values as they are. */
export function runQuery(query: ParsedQuery, table: TypedTable, now = 0): QueryAnswer {
  checkQuery(query, table);
  const where = query.where;
  const rows = where ? table.rows.filter((row) => holds(where, (id) => row[columnIndex(table, id)] ?? null, now)) : table.rows;
  const grouping = query.groupBy.length > 0 || query.pivot.length > 0 || selectedItems(query, table).some(hasAggregate);
  const { columns, records } = grouping ? groupedRecords(query, table, rows, now) : plainRecords(query, table, rows, now);
  const page = ordered(records, query.orderBy).slice(query.offset);
  const shown = query.limit === null ? page : page.slice(0, query.limit);
  return { header: columns.map((column) => headerOf(query, table, column)), rows: shown.map((record) => record.cells) };
}
