/**
 * The lists behind COMBINATIONS, PERMUTATIONS and CARTESIAN, in the order Python's itertools
 * `combinations`, `permutations` and `product` give them: lexicographic by the items' positions. The
 * rows are counted before any is built, and a list that would not fit on the sheet is #NUM!. Pure.
 */

import { fitsInSheet } from "../cellArray";
import { firstError } from "../logicalValues";
import { CALC_ERROR, NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { combinations, permutations, wholePart } from "./integer-math";

/** The cells of a range read across each row, blanks left out; an error cell is the answer. */
export function presentCells(grid: readonly (readonly CellValue[])[]): CellValue[] | SpreadsheetError {
  const cells = grid.flat();
  return firstError(cells) ?? cells.filter((cell) => cell !== "");
}

/** The items to list: the cells present, none at all #CALC!. */
export function listItems(grid: readonly (readonly CellValue[])[]): CellValue[] | SpreadsheetError {
  const items = presentCells(grid);
  return Array.isArray(items) && items.length === 0 ? CALC_ERROR : items;
}

/** The k chosen and the row count, or #NUM! for k below 1, past the items, or a list past the sheet. */
function sizeOf(count: (n: number, k: number) => number | SpreadsheetError, n: number, size: number): [number, number] | SpreadsheetError {
  const k = wholePart(size);
  if (!(k >= 1) || k > n) return NUM_ERROR;
  const rows = count(n, k);
  return isSpreadsheetErrorValue(rows) || !fitsInSheet(rows, k) ? NUM_ERROR : [k, rows];
}

/** The next k of n indexes in increasing order after `indexes`, lexicographically; null after the last. */
function nextCombination(indexes: readonly number[], n: number): number[] | null {
  const k = indexes.length;
  const pivot = indexes.findLastIndex((index, position) => index < n - k + position);
  if (pivot < 0) return null;
  const start = (indexes[pivot] ?? 0) + 1;
  return indexes.map((index, position) => (position < pivot ? index : start + position - pivot));
}

/** The smallest index from `from` up that `used` does not hold, or null when none is left below n. */
const nextUnused = (from: number, used: ReadonlySet<number>, n: number): number | null =>
  from >= n ? null : used.has(from) ? nextUnused(from + 1, used, n) : from;

/** `prefix` extended to k indexes with the smallest unused ones, in increasing order. */
const filledWithSmallest = (prefix: readonly number[], k: number, n: number): number[] =>
  prefix.length >= k ? [...prefix] : filledWithSmallest([...prefix, nextUnused(0, new Set(prefix), n) ?? 0], k, n);

/** The index that could follow the ones before `position` in place of the one there, or null. */
const raisedAt = (indexes: readonly number[], position: number, n: number): number | null =>
  nextUnused((indexes[position] ?? 0) + 1, new Set(indexes.slice(0, position)), n);

/** The next k distinct indexes of n after `indexes`, lexicographically; null after the last. */
function nextPermutation(indexes: readonly number[], n: number): number[] | null {
  const pivot = indexes.findLastIndex((_, position) => raisedAt(indexes, position, n) !== null);
  if (pivot < 0) return null;
  return filledWithSmallest([...indexes.slice(0, pivot), raisedAt(indexes, pivot, n) ?? 0], indexes.length, n);
}

/** `count` rows of indexes from `first`, each the successor of the one before. */
function indexRows(first: number[], count: number, successor: (indexes: readonly number[]) => number[] | null): number[][] {
  return Array.from({ length: count - 1 }).reduce<number[][]>(
    (rows) => {
      const next = successor(rows.at(-1) ?? first);
      if (next) rows.push(next);
      return rows;
    },
    [first],
  );
}

const itemsAt = (items: readonly CellValue[], rows: readonly (readonly number[])[]): CellArray => rows.map((row) => row.map((index) => items[index] ?? ""));

const firstIndexes = (k: number): number[] => Array.from({ length: k }, (_, index) => index);

/** COMBINATIONS: every choice of k items, a row each, as itertools.combinations lists them. */
export function combinationRows(items: readonly CellValue[], size: number): CellArray | SpreadsheetError {
  const sized = sizeOf(combinations, items.length, size);
  if (isSpreadsheetErrorValue(sized)) return sized;
  const [k, count] = sized;
  return itemsAt(
    items,
    indexRows(firstIndexes(k), count, (indexes) => nextCombination(indexes, items.length)),
  );
}

/** PERMUTATIONS: every ordering of k items, a row each, as itertools.permutations lists them. */
export function permutationRows(items: readonly CellValue[], size: number): CellArray | SpreadsheetError {
  const sized = sizeOf(permutations, items.length, size);
  if (isSpreadsheetErrorValue(sized)) return sized;
  const [k, count] = sized;
  return itemsAt(
    items,
    indexRows(firstIndexes(k), count, (indexes) => nextPermutation(indexes, items.length)),
  );
}

/** The digits of `row` in the mixed radix of the lists' lengths, the last list varying fastest. */
const digitsOf = (row: number, lengths: readonly number[]): number[] =>
  lengths.reduceRight<{ rest: number; digits: number[] }>(
    ({ rest, digits }, length) => ({ rest: Math.floor(rest / length), digits: [rest % length, ...digits] }),
    { rest: row, digits: [] },
  ).digits;

/** CARTESIAN: a row per way to take one item from each list, as itertools.product lists them. */
export function cartesianRows(lists: readonly (readonly CellValue[])[]): CellArray | SpreadsheetError {
  const lengths = lists.map((list) => list.length);
  const count = lengths.reduce((product, length) => product * length, 1);
  if (!fitsInSheet(count, lists.length)) return NUM_ERROR;
  return Array.from({ length: count }, (_, row) => digitsOf(row, lengths).map((digit, list) => lists[list]?.[digit] ?? ""));
}
