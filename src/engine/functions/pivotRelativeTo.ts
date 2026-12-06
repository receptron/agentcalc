/**
 * PIVOTBY's relative_to: which total a two-parameter function (PERCENTOF, LAMBDA(part, whole)) is
 * given as its second argument for the cell where a row node meets a column node. 0 the column's
 * total, 1 the row's, 2 the grand total, 3 the row's share of the column's parent, 4 the column's
 * share of the row's parent. A node's parent is the node one key shorter, the whole axis for a
 * first-level node or a single-key axis. As formulon's PivotCalc::cell_agg and axis_parent
 * (src/eval/groupby_pivotby/pivotby.cpp and common.cpp, Apache-2.0, https://github.com/libraz/formulon).
 */

import type { CellArray } from "../types";
import { prefixIdentity, type AxisNode } from "./group-by-math";

export const RELATIVE_TO = { columnTotal: 0, rowTotal: 1, grandTotal: 2, parentColumnTotal: 3, parentRowTotal: 4 } as const;

export type RelativeTo = (typeof RELATIVE_TO)[keyof typeof RELATIVE_TO];

/** The relative_to a number reads as, truncated; null when it names none of them. */
export const relativeToOf = (chosen: number): RelativeTo | null => Object.values(RELATIVE_TO).find((known) => known === Math.trunc(chosen)) ?? null;

/** The data rows of `node`'s parent on an axis whose key cells are `keys`, from `allRows`. */
export function parentRows(node: AxisNode, keys: CellArray, allRows: readonly number[]): readonly number[] {
  const length = node.level - 1;
  if (length < 1) return allRows;
  const identity = prefixIdentity(node.key, length);
  return allRows.filter((row) => prefixIdentity(keys[row] ?? [], length) === identity);
}

/** Each axis's parent rows by node, each found once; and all included rows. */
export interface RelativeAxes {
  rowParent: (node: AxisNode) => readonly number[];
  columnParent: (node: AxisNode) => readonly number[];
  allRows: readonly number[];
}

const cachedParent = (keys: CellArray, allRows: readonly number[]): ((node: AxisNode) => readonly number[]) => {
  const found = new Map<AxisNode, readonly number[]>();
  return (node) => {
    const known = found.get(node);
    if (known) return known;
    const rows = parentRows(node, keys, allRows);
    found.set(node, rows);
    return rows;
  };
};

export const relativeAxes = (rowKeys: CellArray, columnKeys: CellArray, allRows: readonly number[]): RelativeAxes => ({
  rowParent: cachedParent(rowKeys, allRows),
  columnParent: cachedParent(columnKeys, allRows),
  allRows,
});

const within = (rows: readonly number[], others: readonly number[]): number[] => {
  const kept = new Set(others);
  return rows.filter((row) => kept.has(row));
};

type TotalRows = (row: AxisNode, column: AxisNode, axes: RelativeAxes) => readonly number[];

const TOTAL_ROWS: Record<RelativeTo, TotalRows> = {
  [RELATIVE_TO.columnTotal]: (_row, column) => column.rows,
  [RELATIVE_TO.rowTotal]: (row) => row.rows,
  [RELATIVE_TO.grandTotal]: (_row, _column, axes) => axes.allRows,
  [RELATIVE_TO.parentColumnTotal]: (row, column, axes) => within(axes.columnParent(column), row.rows),
  [RELATIVE_TO.parentRowTotal]: (row, column, axes) => within(column.rows, axes.rowParent(row)),
};

/** The data rows of the total `relativeTo` names for the cell where `row` meets `column`. */
export const relativeRows = (relativeTo: RelativeTo, row: AxisNode, column: AxisNode, axes: RelativeAxes): readonly number[] =>
  TOTAL_ROWS[relativeTo](row, column, axes);
