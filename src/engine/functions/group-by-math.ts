/**
 * GROUPBY and PIVOTBY over rows of cells: grouping by key columns (text compared as UNIQUE compares
 * it), aggregating each group's values with a function the caller supplies, sorting, and laying
 * out the answer with its header row and totals. The function is also given the values the group's
 * are a share of, for PERCENTOF: in GROUPBY all included values of the column. PIVOTBY's layout is
 * in pivotLayout.ts.
 */

import type { CellArray, CellValue } from "../types";
import { cellIdentity } from "./array-functions-math";
import { groupOrder, type FieldRelationship, type GroupSortPlan, type OrderedGroup } from "./groupOrder";
import { GRAND_TOTAL_LABEL, TOTAL_LABEL } from "./groupByLabels";
import { aggregateLines, lineLabel, type AggregateColumn, type GroupFunctions } from "./groupFunctionLayout";

export type Aggregate = (values: CellArray, whole: CellArray) => CellValue;

/** The label of GROUPBY's grand total row: Excel says `総計` (Grand Total) once subtotal rows are laid out
 *  beside it, and `合計` (Total) when it is the only total. */
export const grandTotalLabel = (subtotalLevels: number): string => (subtotalLevels > 0 ? GRAND_TOTAL_LABEL : TOTAL_LABEL);

/** Whether the first row of `values` reads as a header row, as Excel decides when field_headers is
 *  left out: some column's first cell is text and its second is not (a number, a logical or blank).
 *  A second cell of `=""` counts as blank: a table's cells hold "" for both, and blank is the usual one. */
export const hasHeaderRow = (values: CellArray): boolean =>
  values.length >= 2 && (values[0] ?? []).some((cell, col) => typeof cell === "string" && cell !== "" && !isText(values[1]?.[col] ?? ""));

const isText = (cell: CellValue): boolean => typeof cell === "string" && cell !== "";

/** A group: its key cells and the rows of the data it holds. */
export interface Group {
  key: CellValue[];
  rows: number[];
}

/** The groups of `keys` (one row of key cells per data row) over the rows `included`, in the order
 *  each key first appears. */
export function groupsOf(keys: CellArray, included: readonly boolean[]): Group[] {
  const byIdentity = new Map<string, Group>();
  keys.forEach((key, row) => {
    if (!included[row]) return;
    const identity = JSON.stringify(key.map(cellIdentity));
    const group = byIdentity.get(identity) ?? { key, rows: [] };
    group.rows.push(row);
    byIdentity.set(identity, group);
  });
  return Array.from(byIdentity.values());
}

/** Column `col` of `values` at `rows`, as a column. */
const columnAt = (values: CellArray, col: number, rows: readonly number[]): CellArray => rows.map((row) => [values[row]?.[col] ?? ""]);

/** An aggregate column over `rows`, a share of `wholeRows`; blank when there is no such column. */
export const aggregatedCell = (values: CellArray, column: AggregateColumn | undefined, rows: readonly number[], wholeRows: readonly number[]): CellValue =>
  column ? column.aggregate(columnAt(values, column.col, rows), columnAt(values, column.col, wholeRows)) : "";

export interface GroupByOptions {
  /** The rows to show above the answer: function labels, field names, or none. */
  headers: CellArray;
  /** 0 none; 1 a grand total; n also subtotals for the first 1 … n − 1 keys (as many as the key
   *  columns allow); negative at the top. */
  totalDepth: number;
  sortPlan: GroupSortPlan;
  relationship: FieldRelationship;
}

/** GROUPBY's data, once its arguments are read. */
export interface GroupByData {
  keys: CellArray;
  values: CellArray;
  included: readonly boolean[];
  functions: GroupFunctions;
}

/** GROUPBY's answer: the rows of each group (keys, then aggregates; a row per function down), sorted, with totals as asked. */
export function groupByTable(data: GroupByData, options: GroupByOptions): CellArray {
  const { keys, values, included, functions } = data;
  const keyWidth = keys[0]?.length ?? 0;
  const allRows = included.flatMap((isIncluded, row) => (isIncluded ? [row] : []));
  const lines = aggregateLines(functions, values[0]?.length ?? 0);
  const valueOf = (rows: readonly number[], col: number): CellValue => aggregatedCell(values, lines[0]?.[col], rows, allRows);
  const rowsOf = (key: CellValue[], rows: readonly number[]): CellArray =>
    lines.map((line, index) =>
      keyPrefix(key, keyWidth).concat(
        lineLabel(functions, index),
        line.map((column) => aggregatedCell(values, column, rows, allRows)),
      ),
    );
  const sorted = orderedGroups(groupsOf(keys, included), options.sortPlan, keyWidth, valueOf, options.relationship);
  const groupRows = axisNodes(sorted, keyWidth, options.totalDepth).flatMap((node) => rowsOf(node.key, node.rows));
  const depth = Math.abs(options.totalDepth);
  const grandTotal = depth >= 1 ? rowsOf([grandTotalLabel(Math.min(depth, keyWidth) - 1)], allRows) : [];
  const body = options.totalDepth < 0 ? [...grandTotal, ...groupRows] : [...groupRows, ...grandTotal];
  return [...options.headers, ...body];
}

const NO_GROUP: Group = { key: [], rows: [] };

/** The groups in the plan's order. Ordering by a value column needs each group's aggregate of it
 *  (`valueOf`) and the aggregate of each of its key prefixes. */
export function orderedGroups(
  groups: Group[],
  plan: GroupSortPlan,
  keyWidth: number,
  valueOf: (rows: readonly number[], col: number) => CellValue,
  relationship: FieldRelationship = "hierarchy",
): Group[] {
  const column = plan.valueColumn;
  const prefixLengths = Array.from({ length: Math.max(keyWidth - 1, 0) }, (_, index) => index + 1);
  const prefixTotals = column === null ? [] : prefixLengths.map((length) => prefixAggregates(groups, length, (rows) => valueOf(rows, column)));
  const toOrder = groups.map((group): OrderedGroup => {
    if (column === null) return { key: group.key };
    const prefixValues = prefixLengths.map((length) => prefixTotals[length - 1]?.get(prefixIdentity(group.key, length)) ?? "");
    return { key: group.key, value: valueOf(group.rows, column), prefixValues };
  });
  return groupOrder(toOrder, plan, relationship).map((index) => groups[index] ?? NO_GROUP);
}

export const prefixIdentity = (key: CellValue[], length: number): string => JSON.stringify(key.slice(0, length).map(cellIdentity));

/** For each distinct first `length` keys, the aggregate over its groups' rows. */
function prefixAggregates(groups: Group[], length: number, aggregateOf: (rows: readonly number[]) => CellValue): Map<string, CellValue> {
  return new Map(Array.from(blocksOf(groups, length), ([identity, block]) => [identity, aggregateOf(block.flatMap((group) => group.rows))]));
}

/** The groups by their first `length` keys, in the order each first appears. */
const blocksOf = (groups: readonly Group[], length: number): Map<string, Group[]> =>
  groups.reduce((blocks, group) => {
    const identity = prefixIdentity(group.key, length);
    return blocks.set(identity, [...(blocks.get(identity) ?? []), group]);
  }, new Map<string, Group[]>());

/** The first cells of a key, then blanks to the key's width. */
export const keyPrefix = (cells: CellValue[], keyWidth: number): CellValue[] => [...cells, ...Array.from({ length: keyWidth - cells.length }, () => "")];

/** A node of a GROUPBY or PIVOTBY axis: the whole axis (level 0), the groups sharing their first
 *  `level` keys (a subtotal), or one group (level the key width). `key` holds its first `level` keys. */
export interface AxisNode {
  level: number;
  key: CellValue[];
  rows: number[];
}

/** The axis's nodes in output order: the groups as ordered, each block sharing its first 1 … |depth| − 1
 *  keys followed by its subtotal (preceded when depth is negative). As formulon's plan_axis_slots
 *  (src/eval/groupby_pivotby/common.cpp, Apache-2.0, https://github.com/libraz/formulon) lays them out. */
export function axisNodes(groups: readonly Group[], keyWidth: number, depth: number): AxisNode[] {
  const leaf = (group: Group): AxisNode => ({ level: keyWidth, key: group.key, rows: group.rows });
  return Math.abs(depth) < 2 ? groups.map(leaf) : nodesFrom(groups, 1, { keyWidth, depth, leaf });
}

interface AxisPlan {
  keyWidth: number;
  depth: number;
  leaf: (group: Group) => AxisNode;
}

function nodesFrom(groups: readonly Group[], level: number, plan: AxisPlan): AxisNode[] {
  if (level >= plan.keyWidth) return groups.map(plan.leaf);
  return Array.from(blocksOf(groups, level).values()).flatMap((block) => {
    const inner = nodesFrom(block, level + 1, plan);
    if (level >= Math.abs(plan.depth)) return inner;
    const subtotal: AxisNode = { level, key: block[0]?.key.slice(0, level) ?? [], rows: block.flatMap((group) => group.rows) };
    return inner.toSpliced(plan.depth < 0 ? 0 : inner.length, 0, subtotal);
  });
}
