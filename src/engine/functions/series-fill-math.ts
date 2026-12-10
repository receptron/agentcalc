/**
 * The rules of CUMSUM, CUMPROD, CUMMAX, CUMMIN, FILLNA and INTERPOLATE, as pandas' `cumsum`, `cumprod`,
 * `cummax`, `cummin`, `fillna` (with `ffill` and `bfill`) and `interpolate` compute them. A missing point
 * is a blank cell or #N/A, pandas' NaN; one nothing can fill stays #N/A. A running total past the
 * largest number is #NUM!, where pandas writes inf.
 */

import { NA_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { exactShiftExponent } from "./interpolationScale";
import { timesPowerOfTwo } from "./scaledNumber";
import { finiteCell } from "./series-transforms-math";

const NONE = -1;

/** Each point combined with the running result before it, pandas' cumulative operations. */
function running(values: readonly number[], combine: (sofar: number, value: number) => number): CellValue[] {
  const totals = values.reduce<number[]>((sofar, value, index) => {
    sofar.push(index === 0 ? value : combine(sofar[index - 1] ?? 0, value));
    return sofar;
  }, []);
  return totals.map(finiteCell);
}

export const cumulativeSum = (values: readonly number[]): CellValue[] => running(values, (sofar, value) => sofar + value);
export const cumulativeProduct = (values: readonly number[]): CellValue[] => running(values, (sofar, value) => sofar * value);
export const cumulativeMax = (values: readonly number[]): CellValue[] => running(values, Math.max);
export const cumulativeMin = (values: readonly number[]): CellValue[] => running(values, Math.min);

const isNotAvailable = (cell: CellValue): boolean => isSpreadsheetErrorValue(cell) && cell.code === NA_ERROR.code;

/** A missing point: a blank cell (read as empty text) or #N/A. */
export const isMissing = (cell: CellValue): boolean => cell === "" || isNotAvailable(cell);

/** For each point, the index of the nearest known point at or before it, or NONE. */
function knownAtOrBefore(cells: readonly CellValue[]): number[] {
  return cells.reduce<number[]>((nearest, cell, index) => {
    nearest.push(isMissing(cell) ? (nearest[index - 1] ?? NONE) : index);
    return nearest;
  }, []);
}

/** For each point, the index of the nearest known point at or after it, or NONE. */
const knownAtOrAfter = (cells: readonly CellValue[]): number[] =>
  knownAtOrBefore(cells.toReversed())
    .map((index) => (index === NONE ? NONE : cells.length - 1 - index))
    .toReversed();

/** FILLNA's two methods: from the nearest known point before, or after. */
export type FillMethod = "ffill" | "bfill";

/** Each missing point filled from the nearest known point on one side, #N/A when there is none. */
export function filledFrom(cells: readonly CellValue[], method: FillMethod): CellValue[] {
  const nearest = method === "ffill" ? knownAtOrBefore(cells) : knownAtOrAfter(cells);
  return nearest.map((index) => (index === NONE ? NA_ERROR : (cells[index] ?? NA_ERROR)));
}

/** Each missing point replaced by `value`; #N/A as the value fills nothing, as pandas' fillna(NaN), while "" fills empty text. */
export const filledWith = (cells: readonly CellValue[], value: CellValue): CellValue[] =>
  isNotAvailable(value) ? [...cells] : cells.map((cell) => (isMissing(cell) ? value : cell));

/** A missing point between known numbers at `before` and `after`: on the line through them; past the last, the last. */
function between(numbers: readonly number[], index: number, before: number, after: number): number | SpreadsheetError {
  const [low, high] = [numbers[before] ?? 0, numbers[after] ?? 0];
  if (before === NONE) return NA_ERROR;
  if (after === NONE) return low;
  return low + ((high - low) * (index - before)) / (after - before);
}

/** A value found on known numbers shifted by 2^-shift, at their own scale. */
const shiftedBack = (value: number | SpreadsheetError, shift: number): CellValue => (typeof value === "number" ? timesPowerOfTwo(value, shift) : value);

/** INTERPOLATE: linear by position between known points; #N/A before the first, the last value after
 *  the last, as pandas' default. Worked on the known numbers shifted near 1 by a power of two when every
 *  one comes back exactly (interpolationScale.ts), so values far apart near the largest number do not overflow. A known point that is not a number is #VALUE!; an error other than #N/A is the answer. */
export function interpolated(cells: readonly CellValue[]): CellValue[] | SpreadsheetError {
  const known = cells.filter((cell) => !isMissing(cell));
  const failed = known.find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell));
  if (failed) return failed;
  if (!known.every((cell) => typeof cell === "number")) return VALUE_ERROR;
  const numbers = cells.map((cell) => (typeof cell === "number" ? cell : 0));
  const shift = exactShiftExponent(numbers) ?? 0;
  const shifted = numbers.map((value) => timesPowerOfTwo(value, -shift));
  const [before, after] = [knownAtOrBefore(cells), knownAtOrAfter(cells)];
  const filled = (index: number): CellValue => shiftedBack(between(shifted, index, before[index] ?? NONE, after[index] ?? NONE), shift);
  return cells.map((cell, index) => (isMissing(cell) ? finiteCell(filled(index)) : cell));
}
