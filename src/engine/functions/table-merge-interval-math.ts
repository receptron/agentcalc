/**
 * The rules of MERGE.INTERVAL: each left row joined to every right row whose interval holds its value,
 * as SQL's `JOIN … ON x BETWEEN lo AND hi` joins them and pandas reaches it with a cross merge filtered by
 * the condition. A blank bound is unbounded on its side; a blank value is in no interval.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { joinedTable, PANDAS_SUFFIXES, type MergeSide, type Pair } from "./table-merge-math";

/** Which ends of an interval hold their bound, as pandas' IntervalIndex `closed`. */
export type IntervalClosed = "left" | "right" | "both" | "neither";
export const INTERVAL_CLOSED: readonly IntervalClosed[] = ["left", "right", "both", "neither"];
export const isIntervalClosed = (name: string): name is IntervalClosed => INTERVAL_CLOSED.some((closed) => closed === name);

/** MERGE.INTERVAL's joins: matched rows only, or every left row too. */
export type IntervalHow = "inner" | "left";
export const INTERVAL_HOWS: readonly IntervalHow[] = ["inner", "left"];
export const isIntervalHow = (name: string): name is IntervalHow => INTERVAL_HOWS.some((how) => how === name);

/** An interval's bounds, null where it is unbounded. */
export interface Interval {
  lo: number | null;
  hi: number | null;
}

/** A column's cells, a blank as null; null for the column when a cell is neither a number nor blank. */
function numbersIn(side: MergeSide, column: number): (number | null)[] | null {
  const cells = side.body.map((row) => row[column] ?? "");
  const readable = cells.every((cell) => cell === "" || typeof cell === "number");
  return readable ? cells.map((cell) => (typeof cell === "number" ? cell : null)) : null;
}

/** The right side's intervals (its first key lo, its second hi); null when a bound is not a number or
 *  blank, or a lo is above its hi. */
function intervalsOf(right: MergeSide): Interval[] | null {
  const [los, his] = [numbersIn(right, right.keys[0] ?? 0), numbersIn(right, right.keys[1] ?? 0)];
  if (los === null || his === null) return null;
  const intervals = los.map((lo, at): Interval => ({ lo, hi: his[at] ?? null }));
  return intervals.some(({ lo, hi }) => lo !== null && hi !== null && lo > hi) ? null : intervals;
}

const closesLeft = (closed: IntervalClosed): boolean => closed === "left" || closed === "both";
const closesRight = (closed: IntervalClosed): boolean => closed === "right" || closed === "both";

/** Whether `interval`, closed as `closed` says, holds `value`. */
export function holds(value: number, { lo, hi }: Interval, closed: IntervalClosed): boolean {
  const aboveLo = lo === null || (closesLeft(closed) ? lo <= value : lo < value);
  const belowHi = hi === null || (closesRight(closed) ? value <= hi : value < hi);
  return aboveLo && belowHi;
}

/** The intervals holding `value`, by position, in order; none for a blank value. */
const holding = (value: number | null, intervals: readonly Interval[], closed: IntervalClosed): number[] =>
  value === null ? [] : intervals.flatMap((interval, at) => (holds(value, interval, closed) ? [at] : []));

/** How many rows the join makes: each value's intervals, or one row alone for a left join. */
const rowCount = (values: readonly (number | null)[], intervals: readonly Interval[], how: IntervalHow, closed: IntervalClosed): number =>
  values.reduce((total: number, value) => total + Math.max(holding(value, intervals, closed).length, how === "left" ? 1 : 0), 0);

/** Each left row beside each interval holding its value, in left order then right order; alone (a left join) when none does. */
function intervalPairs(values: readonly (number | null)[], intervals: readonly Interval[], how: IntervalHow, closed: IntervalClosed): Pair[] {
  return values.flatMap((value, row): Pair[] => {
    const found = holding(value, intervals, closed);
    const partners: (number | null)[] = found.length === 0 && how === "left" ? [null] : found;
    return partners.map((partner): Pair => [row, partner]);
  });
}

/** MERGE.INTERVAL: the left table's columns then the right's (clashing names suffixed _x and _y, as
 *  pandas' cross merge suffixes them), a row per pair. The left side's first key is the value column,
 *  the right side's keys lo and hi. #VALUE! for a cell in them that is not a number or blank, a lo above
 *  its hi, or names pandas refuses; #NUM! for a join past the sheet, counted before any row is built. */
export function mergedInterval(left: MergeSide, right: MergeSide, how: IntervalHow, closed: IntervalClosed): CellArray | SpreadsheetError {
  const values = numbersIn(left, left.keys[0] ?? 0);
  const intervals = intervalsOf(right);
  if (values === null || intervals === null) return VALUE_ERROR;
  const [crossLeft, crossRight] = [
    { ...left, keys: [] },
    { ...right, keys: [] },
  ];
  const header = joinedTable(crossLeft, crossRight, [], PANDAS_SUFFIXES);
  if (!Array.isArray(header)) return header;
  if (!fitsInSheet(rowCount(values, intervals, how, closed) + 1, header[0]?.length ?? 0)) return NUM_ERROR;
  return joinedTable(crossLeft, crossRight, intervalPairs(values, intervals, how, closed), PANDAS_SUFFIXES);
}
