/**
 * The rules of MERGE, as pandas' `merge(left, right, left_on, right_on, how, suffixes)` joins two tables
 * with a header row each on one or more key columns. Keys compare as pandas compares them: text by its
 * exact characters, and a number never equals text; a logical never equals a number either, as in
 * UNIQUE, where pandas finds True == 1. A cell a row has no partner for is blank, where pandas writes NaN.
 */

import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { exactIdentity } from "./table-reshape-math";

/** MERGE's joins, pandas' `how`. */
export type JoinHow = "inner" | "left" | "right" | "outer";
export const JOIN_HOWS: readonly JoinHow[] = ["inner", "left", "right", "outer"];

export const isJoinHow = (name: string): name is JoinHow => JOIN_HOWS.some((how) => how === name);

/** What clashing names take on the left and on the right; "" for none, as pandas' None. */
export type Suffixes = readonly [string, string];
export const PANDAS_SUFFIXES: Suffixes = ["_x", "_y"];

/** One table to join: its header row, its body and the 0-based columns of its keys, in order. */
export interface MergeSide {
  header: readonly CellValue[];
  body: CellArray;
  keys: readonly number[];
}

/** A row of the answer: the left row and the right row it joins, either missing. */
export type Pair = [number | null, number | null];

const keysOf = (side: MergeSide, row: number): CellValue[] => side.keys.map((key) => side.body[row]?.[key] ?? "");

/** What a row's keys are, as one text: rows whose keys all match have the same. */
export const keysIdentity = (side: MergeSide, row: number): string => JSON.stringify(keysOf(side, row).map(exactIdentity));

/** The rows of `side` whose keys match each identity, in order. */
export function rowsByKey(side: MergeSide): Map<string, number[]> {
  return side.body.reduce((rows, _row, index) => {
    const id = keysIdentity(side, index);
    const found = rows.get(id);
    if (found) found.push(index);
    else rows.set(id, [index]);
    return rows;
  }, new Map<string, number[]>());
}

/** Each row of `driver` beside its matches in `other` (in order), or alone when `keepAlone`. */
function drivenPairs(driver: MergeSide, other: MergeSide, keepAlone: boolean, driverIsLeft: boolean): Pair[] {
  const matches = rowsByKey(other);
  return driver.body.flatMap((_row, index): Pair[] => {
    const found = matches.get(keysIdentity(driver, index)) ?? [];
    const partners: (number | null)[] = found.length === 0 && keepAlone ? [null] : found;
    return partners.map((partner): Pair => (driverIsLeft ? [index, partner] : [partner, index]));
  });
}

/** Python's string order: by code point, where JavaScript's `<` compares UTF-16 units and puts 𝄞 before . */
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

/** pandas' order between two rows' keys: by the first key, then the next on a tie. */
const byKeys = (a: readonly CellValue[], b: readonly CellValue[]): number => a.reduce((order: number, key, at) => order || byKey(key, b[at] ?? ""), 0);

/** pandas' outer order: the pairs sorted by their keys, ties in the order they come. */
const sortedByKeys = (pairs: Pair[], keysAt: (pair: Pair) => CellValue[]): Pair[] => pairs.toSorted((a, b) => byKeys(keysAt(a), keysAt(b)));

/** The pairs pandas' `how` produces, in pandas' order. */
export function joinedPairs(left: MergeSide, right: MergeSide, how: JoinHow): Pair[] {
  if (how === "right") return drivenPairs(right, left, true, false);
  const leftPairs = drivenPairs(left, right, how !== "inner", true);
  if (how !== "outer") return leftPairs;
  const matched = new Set(leftPairs.map(([, partner]) => partner));
  const rightAlone = right.body.map((_row, index) => index).filter((index) => !matched.has(index));
  const all = [...leftPairs, ...rightAlone.map((index): Pair => [null, index])];
  return sortedByKeys(all, ([l, r]) => (l === null ? keysOf(right, r ?? 0) : keysOf(left, l)));
}

/** The key columns both sides name alike: each left column with the right column it shares. */
function sharedKeyColumns(left: MergeSide, right: MergeSide): Map<number, number> {
  return left.keys.reduce((shared, leftColumn, at) => {
    const rightColumn = right.keys[at] ?? -1;
    if (!shared.has(leftColumn) && (left.header[leftColumn] ?? "") === (right.header[rightColumn] ?? "")) shared.set(leftColumn, rightColumn);
    return shared;
  }, new Map<number, number>());
}

/** Header names that appear on both sides (other than a shared key) take the side's suffix. */
function suffixed(names: readonly CellValue[], others: readonly CellValue[], suffix: string, shared: readonly CellValue[]): CellValue[] {
  return names.map((name) => (!shared.includes(name) && others.includes(name) ? `${String(name)}${suffix}` : name));
}

/** A left column's cell in a pair's row: the left row's, or for a right row alone the right key in a
 *  shared key column, blank otherwise. */
function leftCell(left: MergeSide, right: MergeSide, [l, r]: Pair, column: number, shared: Map<number, number>): CellValue {
  if (l !== null) return left.body[l]?.[column] ?? "";
  const rightColumn = shared.get(column);
  return rightColumn === undefined || r === null ? "" : (right.body[r]?.[rightColumn] ?? "");
}

const repeatsEarlier = (names: readonly CellValue[], at: number): boolean => names.indexOf(names[at] ?? "") < at;

/** pandas' check within one side: a renamed name repeated where the original name was not. */
const repeatedBySuffix = (renamed: readonly CellValue[], original: readonly CellValue[]): boolean =>
  renamed.some((_name, at) => repeatsEarlier(renamed, at) && !repeatsEarlier(original, at));

/** pandas' check across sides: a renamed name that is a name the other side kept as it was. */
const meetsOtherSide = (renamed: readonly CellValue[], original: readonly CellValue[], otherKept: readonly CellValue[]): boolean =>
  renamed.some((name, at) => name !== original[at] && otherKept.includes(name));

/** Whether the suffixes made a name pandas refuses ("suffixes which cause duplicate columns"). */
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

/** pandas' refusal of a clash with no suffix on either side ("columns overlap but no suffix specified"). */
const overlapsUnsuffixed = (
  left: readonly CellValue[],
  right: readonly CellValue[],
  shared: readonly CellValue[],
  [leftSuffix, rightSuffix]: Suffixes,
): boolean => leftSuffix === "" && rightSuffix === "" && left.some((name) => !shared.includes(name) && right.includes(name));

/** The joined header: each side's names, the clashing ones suffixed; null where pandas refuses them. */
function joinedHeader(left: readonly CellValue[], rightNames: readonly CellValue[], shared: readonly CellValue[], suffixes: Suffixes): CellValue[] | null {
  const leftRenamed = suffixed(left, rightNames, suffixes[0], shared);
  const rightRenamed = suffixed(rightNames, left, suffixes[1], shared);
  const refused = overlapsUnsuffixed(left, rightNames, shared, suffixes) || suffixClashes(left, rightNames, leftRenamed, rightRenamed);
  return refused ? null : [...leftRenamed, ...rightRenamed];
}

/** The joined table: the joined header, then a row per pair. Each key pair with one header shares one
 *  column, filled from whichever side the row has; otherwise both key columns are kept. Key lists of
 *  different lengths, or suffixed names pandas refuses, are #VALUE!. */
export function joinedTable(left: MergeSide, right: MergeSide, pairs: readonly Pair[], suffixes: Suffixes): CellArray | SpreadsheetError {
  if (left.keys.length !== right.keys.length) return VALUE_ERROR;
  const shared = sharedKeyColumns(left, right);
  const sharedNames = [...shared.keys()].map((column) => left.header[column] ?? "");
  const dropped = new Set(shared.values());
  const rightColumns = right.header.map((_name, column) => column).filter((column) => !dropped.has(column));
  const header = joinedHeader(
    left.header,
    rightColumns.map((column) => right.header[column] ?? ""),
    sharedNames,
    suffixes,
  );
  if (header === null) return VALUE_ERROR;
  const rowOf = (pair: Pair): CellValue[] => [
    ...left.header.map((_name, column) => leftCell(left, right, pair, column, shared)),
    ...rightColumns.map((column) => (pair[1] === null ? "" : (right.body[pair[1]]?.[column] ?? ""))),
  ];
  return [header, ...pairs.map(rowOf)];
}

/** pandas `merge`: the rows `how` pairs, in pandas' order, joined as joinedTable joins them. */
export function merged(left: MergeSide, right: MergeSide, how: JoinHow, suffixes: Suffixes = PANDAS_SUFFIXES): CellArray | SpreadsheetError {
  return left.keys.length === right.keys.length ? joinedTable(left, right, joinedPairs(left, right, how), suffixes) : VALUE_ERROR;
}
