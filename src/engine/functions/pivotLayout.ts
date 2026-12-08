/**
 * PIVOTBY's answer, laid out as Excel lays it out: when field headers are shown, a row naming the
 * column fields; a row per column field holding the column keys, each tiled once per value column;
 * when shown, a row naming the row fields and the value columns; then the row nodes, each a row of
 * its keys and its cells. Subtotal nodes restate their key prefix; the grand total says `合計`, or
 * `総計` when its axis has subtotals (groupByLabels.ts). With several value columns the grand-total column keeps
 * its headers and leaves its cells blank. The rules follow formulon's `render_pivotby_output`
 * (src/eval/groupby_pivotby/pivotby.cpp, Apache-2.0, https://github.com/libraz/formulon), adapted to
 * this engine's groups. Each cell's function is also given the values of the total relative_to
 * names (pivotRelativeTo.ts).
 */

import type { CellArray, CellValue } from "../types";
import { aggregatedCell, axisNodes, grandTotalLabel, groupsOf, keyPrefix, orderedGroups, type AxisNode } from "./group-by-math";
import {
  acrossLabels,
  aggregateLines,
  labelColumnWidth,
  lineLabel,
  repeatedValueNames,
  type AggregateColumn,
  type GroupFunctions,
} from "./groupFunctionLayout";
import type { GroupSortPlan } from "./groupOrder";
import { relativeAxes, relativeRows, type RelativeAxes, type RelativeTo } from "./pivotRelativeTo";

/** The field names shown above the answer: one per row field, column field and value column. */
export interface PivotLabels {
  row: CellValue[];
  column: CellValue[];
  value: CellValue[];
}

export interface PivotData {
  rowKeys: CellArray;
  columnKeys: CellArray;
  values: CellArray;
  included: readonly boolean[];
  functions: GroupFunctions;
}

export interface PivotOptions {
  /** As GROUPBY's total_depth, for each axis: 0 no grand total, 1 one after the groups, n also
   *  subtotals for the first 1 … n − 1 keys; negative before them. */
  rowDepth: number;
  columnDepth: number;
  rowPlan: GroupSortPlan;
  columnPlan: GroupSortPlan;
  labels: PivotLabels | null;
  /** Whose total a two-parameter function's second argument is (pivotRelativeTo.ts). */
  relativeTo: RelativeTo;
}

/** What laying out the answer needs, once the axes are ordered. */
interface Pivot {
  data: PivotData;
  rowWidth: number;
  columnWidth: number;
  valueWidth: number;
  /** The aggregate columns of each line a row node takes (groupFunctionLayout.ts). */
  lines: AggregateColumn[][];
  /** How many columns each column node spans: its first line's aggregate columns. */
  span: number;
  /** The label column's width after the row keys (groupFunctionLayout.ts). */
  labelWidth: number;
  rows: AxisNode[];
  columns: AxisNode[];
  rowsOfColumn: Map<AxisNode, Set<number>>;
  relativeTo: RelativeTo;
  axes: RelativeAxes;
  labels: PivotLabels | null;
  rowTotalLabel: string;
  columnTotalLabel: string;
}

const width = (table: CellArray): number => table[0]?.length ?? 0;

const blanks = (count: number): CellValue[] => Array.from({ length: count }, (): CellValue => "");

/** The nodes with the whole axis after them, before them when `depth` is negative, or not at 0. */
const withGrandTotal = (nodes: AxisNode[], grand: AxisNode, depth: number): AxisNode[] => {
  if (depth === 0) return nodes;
  return depth < 0 ? [grand, ...nodes] : [...nodes, grand];
};

/** One axis's nodes in output order. A group's value, for a sort by a value column, is its total
 *  across the other axis; `wholeOf` gives the rows that total is a share of. */
function axis(keys: CellArray, data: PivotData, plan: GroupSortPlan, depth: number, wholeOf: (rows: readonly number[]) => readonly number[]): AxisNode[] {
  const sortColumns = aggregateLines(data.functions, width(data.values))[0] ?? [];
  const valueOf = (rows: readonly number[], col: number): CellValue => aggregatedCell(data.values, sortColumns[col], rows, wholeOf(rows));
  return axisNodes(orderedGroups(groupsOf(keys, data.included), plan, width(keys), valueOf), width(keys), depth);
}

/** PIVOTBY's answer. */
export function pivotTable(data: PivotData, options: PivotOptions): CellArray {
  const allRows = data.included.flatMap((isIncluded, row) => (isIncluded ? [row] : []));
  const grand: AxisNode = { level: 0, key: [], rows: allRows };
  const rows = withGrandTotal(
    axis(data.rowKeys, data, options.rowPlan, options.rowDepth, () => allRows),
    grand,
    options.rowDepth,
  );
  const columns = withGrandTotal(
    axis(data.columnKeys, data, options.columnPlan, options.columnDepth, (nodeRows) => nodeRows),
    grand,
    options.columnDepth,
  );
  const pivot = pivotOf(data, options, rows, columns, allRows);
  return [...headerRows(pivot), ...rows.flatMap((node) => bodyRows(node, pivot))];
}

function pivotOf(data: PivotData, options: PivotOptions, rows: AxisNode[], columns: AxisNode[], allRows: readonly number[]): Pivot {
  const lines = aggregateLines(data.functions, width(data.values));
  return {
    lines,
    span: lines[0]?.length ?? 0,
    labelWidth: labelColumnWidth(data.functions),
    data,
    rowWidth: width(data.rowKeys),
    columnWidth: width(data.columnKeys),
    valueWidth: width(data.values),
    rows,
    columns,
    rowsOfColumn: new Map(columns.map((node) => [node, new Set(node.rows)])),
    relativeTo: options.relativeTo,
    axes: relativeAxes(data.rowKeys, data.columnKeys, allRows),
    labels: options.labels,
    rowTotalLabel: grandTotalLabel(Math.abs(options.rowDepth) - 1),
    columnTotalLabel: grandTotalLabel(Math.abs(options.columnDepth) - 1),
  };
}

/** The rows above the body: field names when shown, then the column keys. */
function headerRows(pivot: Pivot): CellArray {
  const keyRows = Array.from({ length: pivot.columnWidth }, (_, level) => columnKeyRow(level, pivot));
  const functionLabels = acrossLabels(pivot.data.functions, pivot.valueWidth);
  const functionRows = functionLabels ? [[...blanks(pivot.rowWidth), ...pivot.columns.flatMap(() => functionLabels)]] : [];
  if (pivot.labels === null) return [...keyRows, ...functionRows];
  const labels = pivot.labels;
  const namesRow = [...labels.row, ...blanks(pivot.labelWidth), ...pivot.columns.flatMap(() => repeatedValueNames(pivot.data.functions, labels.value))];
  return [columnFieldRow(labels, pivot), ...keyRows, ...functionRows, namesRow];
}

/** The column field names, the first over the first column of the body, each next one a column node's
 *  span further on (as far as the answer reaches). */
function columnFieldRow(labels: PivotLabels, pivot: Pivot): CellValue[] {
  const grandFirst = pivot.columns[0]?.level === 0 ? pivot.span : 0;
  const start = pivot.rowWidth + pivot.labelWidth + grandFirst;
  return Array.from({ length: start - grandFirst + pivot.columns.length * pivot.span }, (_, col) => {
    const offset = col - start;
    return offset >= 0 && offset % pivot.span === 0 ? (labels.column[offset / pivot.span] ?? "") : "";
  });
}

/** The row of the column keys at `level`, each node's tiled across its value columns. */
function columnKeyRow(level: number, pivot: Pivot): CellValue[] {
  const labelOf = (node: AxisNode): CellValue => {
    if (node.level === 0) return level === 0 ? pivot.columnTotalLabel : "";
    return level < node.level ? (node.key[level] ?? "") : "";
  };
  return [...blanks(pivot.rowWidth + pivot.labelWidth), ...pivot.columns.flatMap((node) => Array.from({ length: pivot.span }, () => labelOf(node)))];
}

/** A row node's rows, one per line: its keys (the total label for the whole axis), the line's label when
 *  laid out down, then its cells under each column. */
function bodyRows(node: AxisNode, pivot: Pivot): CellArray {
  const keys = node.level === 0 ? keyPrefix([pivot.rowTotalLabel], pivot.rowWidth) : keyPrefix(node.key, pivot.rowWidth);
  return pivot.lines.map((line, index) => [
    ...keys,
    ...lineLabel(pivot.data.functions, index),
    ...pivot.columns.flatMap((column) => cells(node, column, line, pivot)),
  ]);
}

/** Where a row node meets a column node: each value column aggregated over their common rows, a share
 *  of the total relative_to names; blank where they have none, and in the grand-total column of several value columns. */
function cells(row: AxisNode, column: AxisNode, line: readonly AggregateColumn[], pivot: Pivot): CellValue[] {
  const inColumn = pivot.rowsOfColumn.get(column);
  const common = column.level === 0 || inColumn === undefined ? row.rows : row.rows.filter((dataRow) => inColumn.has(dataRow));
  if (common.length === 0 || (column.level === 0 && pivot.valueWidth > 1)) return blanks(line.length);
  const whole = relativeRows(pivot.relativeTo, row, column, pivot.axes);
  return line.map((aggregateColumn) => aggregatedCell(pivot.data.values, aggregateColumn, common, whole));
}
