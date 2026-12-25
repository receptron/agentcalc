/**
 * Pure rules for the analysis functions (correlation, regression, percentiles,
 * ranks, population spread), separated from the range-reading handlers so they
 * can be unit-tested directly.
 */

import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isRangeNumber } from "../numericCoercion";
import { toNumber } from "../registry";
import type { CellValue } from "../types";
import { correctedSumOfProducts, correctedSumOfSquares } from "./centredDeviations";
import { overflowSafe } from "./overflowSafe";
import { snappedToWhole } from "../digitCount";
import { pairScaled } from "./pairScale";
import type { NumericPairs } from "./numericPairs";
import { sampleMean } from "./sampleMean";
import { withinSignedUnitInterval } from "./unitInterval";
import type { SparseCells } from "../sparseCells";
import { firstErrorOf, keptPairs } from "../sparseProducts";

const MIN_PAIRS = 2;
const PERCENT_MAX = 1;
const QUARTILES_IN_WHOLE = 4;

export const mean = overflowSafe((values: number[]): number => sampleMean(values), 1);

/** Each value less the mean. */
export const deviationsFrom = (values: readonly number[], center: number): number[] => values.map((value) => value - center);

/** The mean of `values` less `center`, a mean rounded to a double: what the deviations from it average. */
export const meanRemainder = (values: readonly number[], center: number): number =>
  values.length === 0 ? 0 : deviationsFrom(values, center).reduce((sum, deviation) => sum + deviation, 0) / values.length;

export const sumOfSquaredDeviations = (values: number[]): number => {
  const deviations = deviationsFrom(values, mean(values));
  return correctedSumOfSquares(deviations);
};

/**
 * Pair two ranges by position, keeping only the pairs where both cells hold a
 * number. Excel skips a pair with a blank or text on either side, rather than
 * reading it as 0, which would pull the line towards the origin. Ranges of
 * different sizes have no pairing, so Excel answers `#N/A`.
 */
export function numericPairs(yValues: CellValue[], xValues: CellValue[]): NumericPairs | SpreadsheetError {
  if (yValues.length !== xValues.length) return NA_ERROR;
  const kept = yValues.flatMap((y, index): { y: number; x: number }[] => {
    const x = xValues[index];
    return isRangeNumber(y) && x !== undefined && isRangeNumber(x) ? [{ y: toNumber(y), x: toNumber(x) }] : [];
  });
  return { ys: kept.map((pair) => pair.y), xs: kept.map((pair) => pair.x) };
}

/** `numericPairs` over two lists kept as their stored cells (sparseCells.ts): the first error cell in either list,
 *  then #N/A for lists of different sizes; a place the first list does not keep is blank and makes no pair. */
export function storedNumericPairs(first: SparseCells, second: SparseCells): NumericPairs | SpreadsheetError {
  const failed = firstErrorOf([first, second]);
  if (failed !== undefined) return failed;
  return first.size === second.size ? numericPairs(...keptPairs(first, second)) : NA_ERROR;
}

export const sumOfCrossDeviations = ({ ys, xs }: NumericPairs): number => correctedSumOfProducts(deviationsFrom(ys, mean(ys)), deviationsFrom(xs, mean(xs)));

// The smallest positive double with full precision; below it a product has lost digits or is 0.
const SMALLEST_NORMAL = 2 ** -1022;

/**
 * √(a·b) for two sums of squares: the root of their product while that product is a normal number, as
 * it always was, else the product of their roots. Scaling the data (pairScale.ts) keeps ordinary data on
 * the first path; nearly constant data has sums far below its magnitude, which no scaling by magnitude
 * reaches, and their product fell below the normal numbers: the correlation was `#DIV/0!`.
 */
export function rootOfProduct(a: number, b: number): number {
  const product = a * b;
  return product >= SMALLEST_NORMAL && Number.isFinite(product) ? Math.sqrt(product) : Math.sqrt(a) * Math.sqrt(b);
}

/** Pearson correlation (CORREL). Fewer than two pairs, or a side that never
 *  varies, leaves a zero denominator: `#DIV/0!`. Collinear data can round past ±1, which
 *  Cauchy–Schwarz rules out; scipy's pearsonr clips the same way. */
export const correlation = pairScaled(
  (pairs: NumericPairs): number | SpreadsheetError => {
    if (pairs.ys.length < MIN_PAIRS) return DIV_ZERO_ERROR;
    const denominator = rootOfProduct(sumOfSquaredDeviations(pairs.ys), sumOfSquaredDeviations(pairs.xs));
    return denominator === 0 ? DIV_ZERO_ERROR : withinSignedUnitInterval(sumOfCrossDeviations(pairs) / denominator);
  },
  { yDegree: 0, xDegree: 0 },
);

/** Least-squares slope of y on x (SLOPE). An x that never varies has no slope: `#DIV/0!`. */
export const slope = pairScaled(
  (pairs: NumericPairs): number | SpreadsheetError => {
    if (pairs.ys.length < MIN_PAIRS) return DIV_ZERO_ERROR;
    const xSpread = sumOfSquaredDeviations(pairs.xs);
    return xSpread === 0 ? DIV_ZERO_ERROR : sumOfCrossDeviations(pairs) / xSpread;
  },
  { yDegree: 1, xDegree: -1 },
);

/** Where the least-squares line crosses x = 0 (INTERCEPT). */
export const intercept = pairScaled(
  (pairs: NumericPairs): number | SpreadsheetError => {
    const fitted = slope(pairs);
    return typeof fitted === "number" ? mean(pairs.ys) - fitted * mean(pairs.xs) : fitted;
  },
  { yDegree: 1, xDegree: 0 },
);

/** The square of the correlation (RSQ). */
export function rSquared(pairs: NumericPairs): number | SpreadsheetError {
  const r = correlation(pairs);
  return typeof r === "number" ? r * r : r;
}

/**
 * The k-th percentile, interpolated the way PERCENTILE and PERCENTILE.INC do:
 * the value at position `k*(n-1)` of the sorted list, linear between its two
 * neighbours. A k outside 0..1, or nothing to rank, is `#NUM!`.
 */
export function percentileInclusive(values: number[], k: number): number | SpreadsheetError {
  if (values.length === 0 || k < 0 || k > PERCENT_MAX) return NUM_ERROR;
  const sorted = values.toSorted((a, b) => a - b);
  const position = k * (sorted.length - 1);
  const lower = sorted[Math.floor(position)] ?? 0;
  const upper = sorted[Math.ceil(position)] ?? lower;
  return lower + (position - Math.floor(position)) * (upper - lower);
}

/** QUARTILE: the quarter is truncated to 0..4 (0 is the minimum, 4 the maximum). */
export function quartileInclusive(values: number[], quarter: number): number | SpreadsheetError {
  const whole = Math.trunc(quarter);
  if (whole < 0 || whole > QUARTILES_IN_WHOLE) return NUM_ERROR;
  return percentileInclusive(values, whole / QUARTILES_IN_WHOLE);
}

/** The 1-based place, in ascending order, of the k-th largest (`largest`) or k-th smallest of `count`
 *  values, as Excel picks it (formulon's kth_ascending_position): a k below 1, or above the count once
 *  LARGE has snapped it to a near whole number, is #NUM!; a fractional k picks LARGE's
 *  trunc(count + 1 - k) and SMALL's trunc(k), so `SMALL(x,2.999)` is the second smallest. */
export function kthAscendingPlace(k: number, count: number, largest: boolean): number | SpreadsheetError {
  const read = largest ? snappedToWhole(k) : k;
  if (count === 0 || k < 1 || read > count) return NUM_ERROR;
  return largest ? Math.trunc(count + 1 - read) : Math.trunc(read);
}

const kthOf = (values: number[], k: number, largest: boolean): number | SpreadsheetError => {
  const place = kthAscendingPlace(k, values.length, largest);
  return typeof place === "number" ? (values.toSorted((a, b) => a - b)[place - 1] ?? NUM_ERROR) : place;
};

/** The k-th largest value (LARGE), its k read as `kthAscendingPlace` reads it. */
export const kthLargest = (values: number[], k: number): number | SpreadsheetError => kthOf(values, k, true);

/** The k-th smallest value (SMALL), its k read as `kthAscendingPlace` reads it. */
export const kthSmallest = (values: number[], k: number): number | SpreadsheetError => kthOf(values, k, false);

/** RANK: 1 + how many values beat `target`, so equal values share the top rank.
 *  A target the list does not contain is `#N/A`. */
export function rankOf(target: number, values: number[], ascending: boolean): number | SpreadsheetError {
  if (!values.includes(target)) return NA_ERROR;
  const beats = (value: number): boolean => (ascending ? value < target : value > target);
  return values.filter(beats).length + 1;
}

/** Population variance (VARP): divided by n, not n-1. Nothing to measure is `#DIV/0!`. */
function populationVarianceOf(values: number[]): number | SpreadsheetError {
  if (values.length === 0) return DIV_ZERO_ERROR;
  return sumOfSquaredDeviations(values) / values.length;
}

export const populationVariance = overflowSafe(populationVarianceOf, 2);

/** Population standard deviation (STDEVP). */
export const populationStdev = overflowSafe((values: number[]): number | SpreadsheetError => {
  const variance = populationVarianceOf(values);
  return typeof variance === "number" ? Math.sqrt(variance) : variance;
}, 1);

/** One condition of SUMIFS / COUNTIFS / AVERAGEIFS: a range read raw, its matcher, and the rows
 *  its index says it could match (ascending), where it has one. A row `isEmptyText` names holds a
 *  formula's empty text, which `matchesEmptyText` answers for, where "" is otherwise a blank cell. */
export interface RangeCondition {
  range: readonly CellValue[];
  matches: (value: CellValue) => boolean;
  candidates?: readonly number[] | undefined;
  isEmptyText?: ((row: number) => boolean) | undefined;
  matchesEmptyText?: boolean | undefined;
}

/** Whether the condition holds in `row`. */
const holdsIn = ({ range, matches, isEmptyText, matchesEmptyText }: RangeCondition, row: number): boolean =>
  isEmptyText?.(row) === true && matchesEmptyText !== undefined ? matchesEmptyText : matches(range[row] ?? "");

/** The shortest list of candidate rows among the conditions, or every row. */
function rowsToTest(size: number, conditions: readonly RangeCondition[]): readonly number[] {
  const lists = conditions.flatMap(({ candidates }) => (candidates ? [candidates] : []));
  if (lists.length === 0) return Array.from({ length: size }, (_, row) => row);
  return lists.reduce((shortest, list) => (list.length < shortest.length ? list : shortest));
}

/**
 * The rows that meet every condition, ascending. Every range must be the size of the first
 * (`size`): a different size has no row-by-row reading, and Excel answers `#VALUE!` rather than
 * aggregating the wrong rows. A row outside a condition's candidates is one it does not match, so
 * only the shortest list of candidates is tested.
 */
export function rowsMeetingAll(size: number, conditions: readonly RangeCondition[]): number[] | SpreadsheetError {
  if (conditions.some(({ range }) => range.length !== size)) return VALUE_ERROR;
  return rowsToTest(size, conditions).filter((row) => conditions.every((condition) => holdsIn(condition, row)));
}
