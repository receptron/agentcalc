/**
 * The order of GROUPBY's and PIVOTBY's groups under a sort_order argument, as Excel orders them.
 * The keys stay a hierarchy: each key column is sorted within the one before it, ascending unless
 * sort_order names it negative, so `{-2}` sorts the second key descending under an ascending first.
 * A value column may be named only alone; then the groups at each level of the hierarchy are
 * ordered by their aggregate of it, outer levels first. The rules follow formulon's `plan_group_sort` and
 * `order_groups` (src/eval/groupby_pivotby/common.cpp, Apache-2.0, https://github.com/libraz/formulon),
 * adapted to this engine's groups. GROUPBY's field_relationship 1 drops the hierarchy: whole rows are compared
 * by the columns sort_order names, in its order, then by every key ascending (Mac ja-JP Excel's recordings).
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cellIdentity, compareForSort } from "./array-functions-math";

const ASCENDING = 1;
const DESCENDING = -1;

/** GROUPBY's field_relationship: 0 the keys form a hierarchy, 1 a flat table. */
export type FieldRelationship = "hierarchy" | "table";

/** One column sort_order names: 0-based among the answer's columns, keys first, and its direction. */
interface NamedSortColumn {
  column: number;
  direction: number;
}

export interface GroupSortPlan {
  /** Each key column's direction: 1 ascending, -1 descending. */
  keyOrders: number[];
  /** The value column the groups are ordered by (0-based), or null to order by the keys alone. */
  valueColumn: number | null;
  valueOrder: number;
  /** The columns in the order sort_order names them. */
  named: NamedSortColumn[];
}

/** The plan of a sort_order's numbers (1-based columns of the answer, keys first; negative is
 *  descending), or null when one names no column of it, or names a value column beside another. */
export function groupSortPlan(sortOrder: readonly number[], keyWidth: number, valueWidth: number): GroupSortPlan | null {
  const plan: GroupSortPlan = { keyOrders: Array.from({ length: keyWidth }, () => ASCENDING), valueColumn: null, valueOrder: ASCENDING, named: [] };
  const fits = (order: number): boolean => {
    const column = Math.abs(order);
    return order !== 0 && column <= keyWidth + valueWidth && (column <= keyWidth || sortOrder.length === 1);
  };
  if (!sortOrder.every(fits)) return null;
  sortOrder.forEach((order) => {
    const column = Math.abs(order) - 1;
    const direction = order < 0 ? DESCENDING : ASCENDING;
    plan.named.push({ column, direction });
    if (column < keyWidth) plan.keyOrders[column] = direction;
    else Object.assign(plan, { valueColumn: column - keyWidth, valueOrder: direction });
  });
  return plan;
}

/** One group to be ordered: its key cells, and when the plan orders by a value column, its aggregate
 *  of that column and the aggregate of each of its key prefixes (the first 1, 2, … keys). */
export interface OrderedGroup {
  key: CellValue[];
  value?: CellValue;
  prefixValues?: CellValue[];
}

const samePrefix = (left: OrderedGroup, right: OrderedGroup, length: number): boolean =>
  left.key.slice(0, length).every((cell, index) => cellIdentity(cell) === cellIdentity(right.key[index] ?? ""));

const byKeys = (left: OrderedGroup, right: OrderedGroup, orders: readonly number[]): number =>
  orders.map((order, col) => compareForSort(left.key[col] ?? "", right.key[col] ?? "", order)).find((difference) => difference !== 0) ?? 0;

/** Where two groups first part at an outer level: that level's aggregates, then its key, ascending. */
function byOuterLevels(left: OrderedGroup, right: OrderedGroup, plan: GroupSortPlan): number {
  const levels = Array.from({ length: Math.max(plan.keyOrders.length - 1, 0) }, (_, index) => index + 1);
  const parting = levels.find((length) => !samePrefix(left, right, length) && outerDifference(left, right, length, plan) !== 0);
  return parting === undefined ? 0 : outerDifference(left, right, parting, plan);
}

const outerDifference = (left: OrderedGroup, right: OrderedGroup, length: number, plan: GroupSortPlan): number =>
  compareForSort(left.prefixValues?.[length - 1] ?? "", right.prefixValues?.[length - 1] ?? "", plan.valueOrder) ||
  compareForSort(left.key[length - 1] ?? "", right.key[length - 1] ?? "", ASCENDING);

const ascendingKeys = (plan: GroupSortPlan): number[] => plan.keyOrders.map(() => ASCENDING);

/** A group whose key holds an error goes after every other, whatever the direction. */
const byErrorKey = (left: OrderedGroup, right: OrderedGroup): number =>
  Number(left.key.some(isSpreadsheetErrorValue)) - Number(right.key.some(isSpreadsheetErrorValue));

/** The hierarchy's order: each key within the one before it, or a value column level by level. */
const byHierarchy = (left: OrderedGroup, right: OrderedGroup, plan: GroupSortPlan): number =>
  plan.valueColumn === null
    ? byKeys(left, right, plan.keyOrders)
    : byOuterLevels(left, right, plan) || compareForSort(left.value ?? "", right.value ?? "", plan.valueOrder) || byKeys(left, right, ascendingKeys(plan));

/** A flat table's order: the named columns in sort_order's order (a value column by the group's aggregate),
 *  then every key ascending. */
function byTable(left: OrderedGroup, right: OrderedGroup, plan: GroupSortPlan): number {
  const keyWidth = plan.keyOrders.length;
  const cellOf = (group: OrderedGroup, column: number): CellValue => (column < keyWidth ? (group.key[column] ?? "") : (group.value ?? ""));
  const named = plan.named.map(({ column, direction }) => compareForSort(cellOf(left, column), cellOf(right, column), direction));
  return named.find((difference) => difference !== 0) ?? byKeys(left, right, ascendingKeys(plan));
}

/** The groups' positions in the order the plan puts them; ties keep their order. */
export function groupOrder(groups: readonly OrderedGroup[], plan: GroupSortPlan, relationship: FieldRelationship = "hierarchy"): number[] {
  const byPlan = (left: OrderedGroup, right: OrderedGroup): number => (relationship === "table" ? byTable(left, right, plan) : byHierarchy(left, right, plan));
  const compare = (left: OrderedGroup, right: OrderedGroup): number => byErrorKey(left, right) || byPlan(left, right);
  return groups.map((_, index) => index).toSorted((left, right) => compare(groups[left] ?? { key: [] }, groups[right] ?? { key: [] }));
}
