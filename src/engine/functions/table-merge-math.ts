/**
 * The rules of MERGE, as pandas' `merge(left, right, left_on, right_on, how)` joins two tables with a
 * header row each. Keys compare as pandas compares them: text by its exact characters, and a number
 * never equals text; a logical never equals a number either, as in UNIQUE, where pandas finds
 * True == 1. A cell a row has no partner for is blank, where pandas writes NaN.
 */

import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { exactIdentity } from "./table-reshape-math";

/** MERGE's joins, pandas' `how`. */
export type JoinHow = "inner" | "left" | "right" | "outer";
export const JOIN_HOWS: readonly JoinHow[] = ["inner", "left", "right", "outer"];

export const isJoinHow = (name: string): name is JoinHow => JOIN_HOWS.some((how) => how === name);

/** One table to join: its header row, its body and the 0-based column of its key. */
export interface MergeSide {
  header: readonly CellValue[];
  body: CellArray;
  key: number;
}

/** A row of the answer: the left row and the right row it joins, either missing. */
type Pair = [number | null, number | null];

const keyOf = (side: MergeSide, row: number): CellValue => side.body[row]?.[side.key] ?? "";

/** The rows of `side` whose key matches each identity, in order. */
function rowsByKey(side: MergeSide): Map<string, number[]> {
  return side.body.reduce((rows, _row, index) => {
    const id = exactIdentity(keyOf(side, index));
    rows.set(id, [...(rows.get(id) ?? []), index]);
    return rows;
  }, new Map<string, number[]>());
}

/** Each row of `driver` beside its matches in `other` (in order), or alone when `keepAlone`. */
function drivenPairs(driver: MergeSide, other: MergeSide, keepAlone: boolean, driverIsLeft: boolean): Pair[] {
  const matches = rowsByKey(other);
  return driver.body.flatMap((_row, index): Pair[] => {
    const found = matches.get(exactIdentity(keyOf(driver, index))) ?? [];
    const partners: (number | null)[] = found.length === 0 && keepAlone ? [null] : found;
    return partners.map((partner): Pair => (driverIsLeft ? [index, partner] : [partner, index]));
  });
}

/** Python's string order: by code point, where JavaScript's `<` compares UTF-16 units and puts 𝄞 before \uE000. */
function byCodePoint(a: string, b: string): number {
  const [left, right] = [Array.from(a), Array.from(b)];
  const at = left.findIndex((character, index) => character !== right[index]);
  if (at < 0) return left.length - right.length;
  if (at >= right.length) return 1;
  return (left[at]?.codePointAt(0) ?? 0) - (right[at]?.codePointAt(0) ?? 0);
}

const [NUMBER_GROUP, TEXT_GROUP, OTHER_GROUP, BLANK_GROUP] = [0, 1, 2, 3];

/** Where a key falls in pandas' outer order: numbers (a logical as 1 or 0), then text, then blank (pandas' NaN). */
function keyGroup(key: CellValue): number {
  if (key === "") return BLANK_GROUP;
  if (typeof key === "number" || typeof key === "boolean") return NUMBER_GROUP;
  return typeof key === "string" ? TEXT_GROUP : OTHER_GROUP;
}

/** pandas' order between two keys: by group, numbers by value, text by code point, the rest as they come. */
function byKey(a: CellValue, b: CellValue): number {
  const group = keyGroup(a) - keyGroup(b);
  if (group !== 0) return group;
  if (keyGroup(a) === NUMBER_GROUP) return Number(a) - Number(b);
  return keyGroup(a) === TEXT_GROUP ? byCodePoint(String(a), String(b)) : 0;
}

/** pandas' outer order: the pairs sorted by key, ties in the order they come. */
const sortedByKey = (pairs: Pair[], keyAt: (pair: Pair) => CellValue): Pair[] => pairs.toSorted((a, b) => byKey(keyAt(a), keyAt(b)));

/** The pairs pandas' `how` produces, in pandas' order. */
function joinedPairs(left: MergeSide, right: MergeSide, how: JoinHow): Pair[] {
  if (how === "right") return drivenPairs(right, left, true, false);
  const leftPairs = drivenPairs(left, right, how !== "inner", true);
  if (how !== "outer") return leftPairs;
  const matched = new Set(leftPairs.map(([, partner]) => partner));
  const rightAlone = right.body.map((_row, index) => index).filter((index) => !matched.has(index));
  const all = [...leftPairs, ...rightAlone.map((index): Pair => [null, index])];
  return sortedByKey(all, ([l, r]) => (l === null ? keyOf(right, r ?? 0) : keyOf(left, l)));
}

/** Header names that appear on both sides (other than a shared key) take pandas' `_x` and `_y`. */
function suffixed(names: readonly CellValue[], others: readonly CellValue[], suffix: string, shared: CellValue | null): CellValue[] {
  return names.map((name) => (name !== shared && others.includes(name) ? `${String(name)}${suffix}` : name));
}

/** A left column's cell in a pair's row: the left row's, or for a right row alone the right key in a
 *  shared key column, blank otherwise. */
function leftCell(left: MergeSide, right: MergeSide, [l, r]: Pair, column: number, keysShared: boolean): CellValue {
  if (l !== null) return left.body[l]?.[column] ?? "";
  return column === left.key && keysShared && r !== null ? keyOf(right, r) : "";
}

const repeatsEarlier = (names: readonly CellValue[], at: number): boolean => names.indexOf(names[at] ?? "") < at;

/** pandas' check within one side: a renamed name repeated where the original name was not. */
const repeatedBySuffix = (renamed: readonly CellValue[], original: readonly CellValue[]): boolean =>
  renamed.some((_name, at) => repeatsEarlier(renamed, at) && !repeatsEarlier(original, at));

/** pandas' check across sides: a renamed name that is a name the other side kept as it was. */
const meetsOtherSide = (renamed: readonly CellValue[], original: readonly CellValue[], otherKept: readonly CellValue[]): boolean =>
  renamed.some((name, at) => name !== original[at] && otherKept.includes(name));

/** Whether `_x` / `_y` made a name pandas refuses ("suffixes which cause duplicate columns"). */
function suffixClashes(
  left: readonly CellValue[],
  right: readonly CellValue[],
  leftRenamed: readonly CellValue[],
  rightRenamed: readonly CellValue[],
): boolean {
  const leftKept = left.filter((name, at) => name === leftRenamed[at]);
  const rightKept = right.filter((name, at) => name === rightRenamed[at]);
  return (
    repeatedBySuffix(leftRenamed, left) ||
    repeatedBySuffix(rightRenamed, right) ||
    meetsOtherSide(leftRenamed, left, rightKept) ||
    meetsOtherSide(rightRenamed, right, leftKept)
  );
}

/** pandas `merge`: the joined header, then a row per pair. When both keys have one header they share
 *  one column, filled from whichever side the row has; otherwise both key columns are kept. A suffixed
 *  name pandas refuses is #VALUE!. */
export function merged(left: MergeSide, right: MergeSide, how: JoinHow): CellArray | SpreadsheetError {
  const leftKeyName = left.header[left.key] ?? "";
  const shared = leftKeyName === (right.header[right.key] ?? "") ? leftKeyName : null;
  const rightColumns = right.header.map((_name, column) => column).filter((column) => shared === null || column !== right.key);
  const rightNames = rightColumns.map((column) => right.header[column] ?? "");
  const [leftRenamed, rightRenamed] = [suffixed(left.header, rightNames, "_x", shared), suffixed(rightNames, left.header, "_y", shared)];
  if (suffixClashes(left.header, rightNames, leftRenamed, rightRenamed)) return VALUE_ERROR;
  const rowOf = ([l, r]: Pair): CellValue[] => [
    ...left.header.map((_name, column) => leftCell(left, right, [l, r], column, shared !== null)),
    ...rightColumns.map((column) => (r === null ? "" : (right.body[r]?.[column] ?? ""))),
  ];
  return [[...leftRenamed, ...rightRenamed], ...joinedPairs(left, right, how).map(rowOf)];
}
