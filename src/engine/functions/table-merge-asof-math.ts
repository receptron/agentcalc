/**
 * The rules of MERGEASOF, as pandas' `merge_asof(left, right, on, by, direction, suffixes)` joins each
 * left row to the right row nearest it on an ordered number column, within rows of equal by keys. The
 * on column must hold numbers in ascending order on both sides, with no blank, as pandas requires.
 */

import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { joinedTable, keysIdentity, PANDAS_SUFFIXES, type MergeSide, type Pair, type Suffixes } from "./table-merge-math";

/** Which right row a left row takes: the last at or before it, the first at or after it, or the closer. */
export type AsofDirection = "backward" | "forward" | "nearest";
export const ASOF_DIRECTIONS: readonly AsofDirection[] = ["backward", "forward", "nearest"];

export const isAsofDirection = (name: string): name is AsofDirection => ASOF_DIRECTIONS.some((direction) => direction === name);

/** A side's on values: numbers in ascending order, or null where pandas refuses the column. */
function onValues(side: MergeSide): number[] | null {
  const on = side.keys[0] ?? 0;
  const values = side.body.map((row) => row[on] ?? "");
  const numbers = values.filter((value): value is number => typeof value === "number");
  const ascending = numbers.every((value, at) => at === 0 || (numbers[at - 1] ?? value) <= value);
  return numbers.length === values.length && ascending ? numbers : null;
}

/** A side with its by keys only, the on key left out. */
const byKeysOf = (side: MergeSide): MergeSide => ({ ...side, keys: side.keys.slice(1) });

/** The right rows of each by identity, in order. */
function rightRowsByGroup(right: MergeSide): Map<string, number[]> {
  const byKeys = byKeysOf(right);
  return right.body.reduce((groups, _row, index) => {
    const id = keysIdentity(byKeys, index);
    groups.set(id, [...(groups.get(id) ?? []), index]);
    return groups;
  }, new Map<string, number[]>());
}

/** The right row a left on value takes among `rows` (ascending by `rightOn`), or null when none does. */
function partner(value: number, rows: readonly number[], rightOn: readonly number[], direction: AsofDirection): number | null {
  const before = rows.findLast((row) => (rightOn[row] ?? value) <= value) ?? null;
  const after = rows.find((row) => (rightOn[row] ?? value) >= value) ?? null;
  if (direction === "backward") return before;
  if (direction === "forward") return after;
  if (before === null || after === null) return before ?? after;
  return value - (rightOn[before] ?? value) <= (rightOn[after] ?? value) - value ? before : after;
}

/** pandas `merge_asof`: the joined header, then each left row beside the right row it takes (blank
 *  when none). The first key of each side is the on column, the rest the by keys. An on column that is
 *  not numbers in ascending order, by lists of different lengths, or names pandas refuses are #VALUE!. */
export function mergedAsof(left: MergeSide, right: MergeSide, direction: AsofDirection, suffixes: Suffixes = PANDAS_SUFFIXES): CellArray | SpreadsheetError {
  const [leftOn, rightOn] = [onValues(left), onValues(right)];
  if (leftOn === null || rightOn === null) return VALUE_ERROR;
  const groups = rightRowsByGroup(right);
  const leftBy = byKeysOf(left);
  const pairs = left.body.map((_row, index): Pair => {
    const rows = groups.get(keysIdentity(leftBy, index)) ?? [];
    return [index, partner(leftOn[index] ?? 0, rows, rightOn, direction)];
  });
  return joinedTable(left, right, pairs, suffixes);
}
