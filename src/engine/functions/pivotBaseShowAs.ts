/**
 * A pivot value field shown against a base field, as Excel's Show Values As offers it: Running Total In
 * (the values of successive items of the base field added up, as pandas' cumsum), Difference From and
 * % Difference From (the value less, or relative to, the base item's, as pandas subtracts it; `(previous)`
 * is diff()). A cell is computed when its node on the base field's axis fixes an item of that field; its
 * line is the nodes with the same keys but that item, at the same other-axis node, and the field's items
 * are those under the same outer keys, in drawn order. A cell that totals across the base field, the base
 * item's own cells, and any cell whose base is missing or blank are blank: no number is guessed. Pure.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { BaseShowValuesAs } from "../pivotSpec";
import { cellIdentity } from "./array-functions-math";
import type { DrawnNode } from "./pivotDrawnAxes";

/** The base item: one of the field's items, or the one before or after the cell's own. */
export type BaseItemChoice = { kind: "item"; item: CellValue } | { kind: "previous" } | { kind: "next" };

/** How a value field is shown: the option, the base field's level on its axis (1 the outermost), and the base item. */
export interface BaseRule {
  showAs: BaseShowValuesAs;
  level: number;
  item: BaseItemChoice | null;
}

const BLANK: CellValue = "";

/** An item as the base item is matched to it when none is the same cell: a number as its text, so 2024 matches "2024", text without case. */
const itemIdentity = (cell: CellValue): string => cellIdentity(typeof cell === "number" ? String(cell) : cell);

/** The identity of a node's keys with the base field's item left out: the line it belongs to. */
const lineIdentity = (node: DrawnNode, level: number): string =>
  JSON.stringify([node.level, ...node.key.map((cell, place) => (place === level - 1 ? "" : cellIdentity(cell)))]);

/** The identity of a node's keys outside the base field: those of the fields before it. */
const outerIdentity = (node: DrawnNode, level: number): string => JSON.stringify(node.key.slice(0, level - 1).map(cellIdentity));

/** Where the axis's items and lines are, for one base field level. */
interface BaseIndex {
  /** The base field's items under each set of outer keys, in drawn order. */
  itemsUnder: Map<string, CellValue[]>;
  /** Each line's nodes by their item's identity. */
  lines: Map<string, Map<string, number>>;
}

/** The base field's items and the lines of `nodes`, for the base field at `level`. */
function baseIndex(nodes: readonly DrawnNode[], level: number): BaseIndex {
  const itemsUnder = new Map<string, CellValue[]>();
  const lines = new Map<string, Map<string, number>>();
  nodes.forEach((node, index) => {
    if (node.level < level) return;
    const item = node.key[level - 1] ?? BLANK;
    if (node.level === level) itemsUnder.set(outerIdentity(node, level), [...(itemsUnder.get(outerIdentity(node, level)) ?? []), item]);
    const line = lines.get(lineIdentity(node, level)) ?? new Map<string, number>();
    lines.set(lineIdentity(node, level), line.set(cellIdentity(item), index));
  });
  return { itemsUnder, lines };
}

/** A cell's place among its items, and the nodes of its line. */
interface CellLine {
  items: CellValue[];
  place: number;
  nodes: Map<string, number>;
}

/** Node `index`'s line, or null when it does not fix an item of the base field. */
function lineOf(nodes: readonly DrawnNode[], index: number, level: number, base: BaseIndex): CellLine | null {
  const node = nodes[index];
  if (node === undefined || node.level < level) return null;
  const items = base.itemsUnder.get(outerIdentity(node, level)) ?? [];
  const own = cellIdentity(node.key[level - 1] ?? BLANK);
  return { items, place: items.findIndex((item) => cellIdentity(item) === own), nodes: base.lines.get(lineIdentity(node, level)) ?? new Map() };
}

/** The line's value at item `item`, under other-axis node `other`; blank when the line has no node for it. */
const valueAt = (line: CellLine, item: CellValue | undefined, cells: readonly (readonly CellValue[])[], other: number): CellValue => {
  const node = item === undefined ? undefined : line.nodes.get(cellIdentity(item));
  return node === undefined ? BLANK : (cells[node]?.[other] ?? BLANK);
};

/** A number, or #NUM! for one past the largest a cell holds. */
const finiteOr = (value: number): CellValue => (Number.isFinite(value) ? value : NUM_ERROR);

/** `total` with `value` added: the first error met stays, an overflow is #NUM!, and what is no number adds nothing. */
const added = (total: CellValue, value: CellValue): CellValue => {
  if (isSpreadsheetErrorValue(total)) return total;
  if (isSpreadsheetErrorValue(value)) return value;
  return typeof total === "number" && typeof value === "number" ? finiteOr(total + value) : total;
};

/** Whether a cell holds a value to show against: a number or an error, not a blank or text. */
const holdsValue = (cell: CellValue): boolean => typeof cell === "number" || isSpreadsheetErrorValue(cell);

/** The running total of the line's items up to the cell's own, in order: blank when its own cell holds no value, even after an error. */
function runningTotal(line: CellLine, own: CellValue, cells: readonly (readonly CellValue[])[], other: number): CellValue {
  if (!holdsValue(own)) return BLANK;
  return line.items.slice(0, line.place + 1).reduce<CellValue>((total, item) => added(total, valueAt(line, item, cells, other)), 0);
}

/** The item the cell is compared with: the chosen item as the line's items spell it, the one before or after; undefined for none. */
function baseItemOf(line: CellLine, choice: BaseItemChoice): CellValue | undefined {
  if (choice.kind === "previous") return line.items[line.place - 1];
  if (choice.kind === "next") return line.items[line.place + 1];
  const exact = line.items.find((item) => cellIdentity(item) === cellIdentity(choice.item));
  return exact ?? line.items.find((item) => itemIdentity(item) === itemIdentity(choice.item));
}

/** The cell's value less the base's, or relative to it; blank for the base item's own cell, or when either holds no value; else an error of either is passed on. */
function difference(line: CellLine, own: CellValue, cells: readonly (readonly CellValue[])[], other: number, rule: BaseRule): CellValue {
  const item = rule.item === null ? undefined : baseItemOf(line, rule.item);
  if (item === undefined || cellIdentity(item) === cellIdentity(line.items[line.place] ?? BLANK)) return BLANK;
  const base = valueAt(line, item, cells, other);
  if (!holdsValue(own) || !holdsValue(base)) return BLANK;
  if (typeof own !== "number") return own;
  if (typeof base !== "number") return base;
  if (rule.showAs === "differenceFrom") return finiteOr(own - base);
  return base === 0 ? DIV_ZERO_ERROR : finiteOr((own - base) / base);
}

/**
 * One value field's cells shown by `rule`, along the axis of the base field: `cells[n][o]` is the value where
 * node `n` of that axis (`nodes`) meets node `o` of the other.
 */
export function shownAgainstBase(nodes: readonly DrawnNode[], cells: readonly (readonly CellValue[])[], rule: BaseRule): CellValue[][] {
  const base = baseIndex(nodes, rule.level);
  return cells.map((row, index) => {
    const line = lineOf(nodes, index, rule.level, base);
    return row.map((own, other) => {
      if (line === null || line.place < 0) return BLANK;
      return rule.showAs === "runningTotalIn" ? runningTotal(line, own, cells, other) : difference(line, own, cells, other, rule);
    });
  });
}
