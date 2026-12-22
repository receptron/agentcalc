/**
 * SCALE's rules: each column of a table's complete rows rescaled as scikit-learn 1.10.0 fits and applies
 * MinMaxScaler(feature_range), MaxAbsScaler, RobustScaler(quantile_range) or QuantileTransformer to it.
 * Pure.
 */

import { NUM_ERROR, VALUE_ERROR, finiteOrNum, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { quantileScaled } from "./quantile-scale-math";
import { sortedQuantile } from "./quantile-math";

export type ScaleMethod = "minmax" | "maxabs" | "robust" | "quantile" | "quantile_normal";
export const SCALE_METHODS: readonly ScaleMethod[] = ["minmax", "maxabs", "robust", "quantile", "quantile_normal"];

/** Two numbers: minmax's output range, or robust's quantile range in percent. */
export type ScaleRange = readonly [number, number];

type ColumnScaler = (column: readonly number[]) => number[];

const PERCENT = 100;
const MINMAX_DEFAULT: ScaleRange = [0, 1];
const ROBUST_DEFAULT: ScaleRange = [25, 75];
// scikit-learn's _handle_zeros_in_scale: a scale below ten machine epsilons is a constant column's, taken as 1.
const CONSTANT_SCALE = 10 * Number.EPSILON;
// Below this many rows numpy's nanmedian goes through masked arrays, which halve the middle value doubled.
const NANMEDIAN_SMALL_ROWS = 600;

const nonZeroScale = (scale: number): number => (scale < CONSTANT_SCALE ? 1 : scale);
const smallest = (column: readonly number[]): number => column.reduce((low, value) => Math.min(low, value), Number.POSITIVE_INFINITY);
const largest = (column: readonly number[]): number => column.reduce((high, value) => Math.max(high, value), Number.NEGATIVE_INFINITY);

/** MinMaxScaler: x · scale + offset, so the column's least maps to low and its greatest to high. */
const minMaxScaler =
  ([low, high]: ScaleRange): ColumnScaler =>
  (column) => {
    const dataMin = smallest(column);
    const factor = (high - low) / nonZeroScale(largest(column) - dataMin);
    const offset = low - dataMin * factor;
    return column.map((x) => x * factor + offset);
  };

/** MaxAbsScaler: each value over the column's largest magnitude. */
const maxAbsScaler: ColumnScaler = (column) => {
  const scale = nonZeroScale(largest(column.map(Math.abs)));
  return column.map((x) => x / scale);
};

/** np.nanmedian of rising values: the middle pair summed and halved, the middle one too when it is a
 *  pair of one (under NANMEDIAN_SMALL_ROWS rows), as numpy's masked median takes it. */
export function numpyMedian(sorted: readonly number[]): number {
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half] ?? Number.NaN;
  if (sorted.length % 2 === 0) return ((sorted[half - 1] ?? Number.NaN) + upper) / 2;
  return sorted.length < NANMEDIAN_SMALL_ROWS ? (upper + upper) / 2 : upper;
}

/** RobustScaler: centred on the median, over the spread between the range's two percentiles. */
const robustScaler =
  ([lowPercent, highPercent]: ScaleRange): ColumnScaler =>
  (column) => {
    const sorted = column.toSorted((a, b) => a - b);
    const centre = numpyMedian(sorted);
    const [low, high] = [lowPercent, highPercent].map((percent) => sortedQuantile(sorted, percent / PERCENT, "linear"));
    const scale = nonZeroScale((high ?? Number.NaN) - (low ?? Number.NaN));
    return column.map((x) => (x - centre) / scale);
  };

const validRange = (method: ScaleMethod, [low, high]: ScaleRange): boolean => (method === "minmax" ? low < high : 0 <= low && low <= high && high <= PERCENT);

/** The method's column scaler: a range given to a method without one is #VALUE!, a range scikit-learn
 *  refuses (minmax's low not below high, robust's not 0 ≤ low ≤ high ≤ 100) #NUM!. */
export function columnScaler(method: ScaleMethod, given: ScaleRange | undefined): ColumnScaler | SpreadsheetError {
  if (method === "quantile" || method === "quantile_normal") {
    if (given) return VALUE_ERROR;
    return (column) => quantileScaled(column, method === "quantile" ? "uniform" : "normal");
  }
  if (method === "maxabs") return given ? VALUE_ERROR : maxAbsScaler;
  const range = given ?? (method === "minmax" ? MINMAX_DEFAULT : ROBUST_DEFAULT);
  if (!validRange(method, range)) return NUM_ERROR;
  return method === "minmax" ? minMaxScaler(range) : robustScaler(range);
}

const columnOf = (rows: readonly (readonly number[])[], at: number): number[] => rows.map((row) => row[at] ?? Number.NaN);

/** Each column of `rows` (at least one, all as wide) scaled on its own; a value past the largest number #NUM!. */
export function scaledRows(rows: readonly (readonly number[])[], scale: ColumnScaler): CellValue[][] {
  const width = rows[0]?.length ?? 0;
  const columns = Array.from({ length: width }, (_, at) => scale(columnOf(rows, at)));
  return rows.map((_, row) => columns.map((column) => finiteOrNum(column[row] ?? Number.NaN)));
}
