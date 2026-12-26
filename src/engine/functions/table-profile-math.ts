/**
 * The rules of VALUECOUNTS, DESCRIBE, CORRMATRIX and COVMATRIX, as pandas' `value_counts()`, `describe()`,
 * `corr()` and `cov()` compute them, over cells already read (a blank cell is empty text). Text is grouped
 * without regard to case, as UNIQUE groups it; an error among the cells is the answer. A column of a table too large
 * to lay out is kept as its stored cells, so only their places can pair with another column.
 */

import { CALC_ERROR, DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { mean, numericPairs, percentileInclusive } from "./analysis-math";
import { cellIdentity } from "./array-functions-math";
import { correlationCoefficient, type CorrelationMethod } from "./correlation-tests-math";
import { isTooLargeToLayOut } from "./completeRows";
import type { NumericPairs } from "./numericPairs";
import { keptPairs } from "../sparseProducts";
import { denseCells, type SparseCells } from "../sparseCells";
import { finiteCell } from "./series-transforms-math";
import { populationCovariance, sampleCovariance } from "./regression-math";
import { worksheetSampleStdev } from "./worksheet-spread-math";

export const firstError = (cells: readonly CellValue[]): SpreadsheetError | undefined =>
  cells.find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell));

interface Tally {
  value: CellValue;
  count: number;
}

/** VALUECOUNTS: each distinct non-blank value and its count (or share), most frequent first, ties in order of first appearance. */
export function valueCounts(cells: readonly CellValue[], normalize: boolean): CellArray | SpreadsheetError {
  const failed = firstError(cells);
  if (failed) return failed;
  const kept = cells.filter((cell) => cell !== "");
  if (kept.length === 0) return CALC_ERROR;
  const tallies = kept.reduce((byIdentity, cell) => {
    const tally = byIdentity.get(cellIdentity(cell));
    if (tally) tally.count += 1;
    else byIdentity.set(cellIdentity(cell), { value: cell, count: 1 });
    return byIdentity;
  }, new Map<string, Tally>());
  const ranked = [...tallies.values()].toSorted((left, right) => right.count - left.count);
  return ranked.map(({ value, count }) => [value, normalize ? count / kept.length : count]);
}

/** DESCRIBE's row labels, pandas' index of `describe()`. */
export const DESCRIBE_LABELS: readonly string[] = ["count", "mean", "std", "min", "25%", "50%", "75%", "max"];
const QUANTILES = [0, 0.25, 0.5, 0.75, 1];

/** One column's summary in DESCRIBE_LABELS order, over its numbers only. */
export function columnSummary(cells: readonly CellValue[]): CellValue[] {
  const numbers = cells.filter((cell): cell is number => typeof cell === "number");
  const average = numbers.length === 0 ? DIV_ZERO_ERROR : mean(numbers);
  const quantiles = QUANTILES.map((q) => finiteCell(percentileInclusive(numbers, q)));
  return [numbers.length, finiteCell(average), worksheetSampleStdev(numbers), ...quantiles];
}

/** A label column, then one column per input column; the headers on top when given. */
export function labelled(rowLabels: readonly CellValue[], columns: readonly CellValue[][], headers: readonly CellValue[] | undefined): CellArray {
  const rows = rowLabels.map((label, index) => [label, ...columns.map((column) => column[index] ?? "")]);
  return headers ? [["", ...headers], ...rows] : rows;
}

/** DESCRIBE: count, mean, std, min, quartiles and max of each column's numbers. */
export function describeColumns(columns: readonly CellValue[][], headers?: readonly CellValue[]): CellArray | SpreadsheetError {
  const failed = firstError(columns.flat()) ?? (headers ? firstError(headers) : undefined);
  return failed ?? labelled(DESCRIBE_LABELS, columns.map(columnSummary), headers);
}

/** A statistic of two columns over the rows where both hold a number. */
type PairStatistic = (pairs: NumericPairs) => CellValue;

/** A column laid out row by row, or the stored cells of one too large to lay out. */
export type ProfileColumn = CellValue[] | SparseCells;

const isLaidOutColumn = (column: ProfileColumn): column is CellValue[] => Array.isArray(column);
const storedOf = (column: ProfileColumn): SparseCells => (isLaidOutColumn(column) ? denseCells(column) : column);

/** A column's cells: every row of a laid-out column, only the kept cells of a stored one. */
export const keptCellsOf = (column: ProfileColumn): CellValue[] => (isLaidOutColumn(column) ? column : [...column.values]);

/** Two columns' numeric pairs; a stored column is paired only at its kept places, the only rows it holds a number. */
const columnPairs = (left: ProfileColumn, right: ProfileColumn): NumericPairs | SpreadsheetError =>
  isLaidOutColumn(left) && isLaidOutColumn(right) ? numericPairs(left, right) : numericPairs(...keptPairs(storedOf(left), storedOf(right)));

function pairStatisticOf(left: ProfileColumn, right: ProfileColumn, statistic: PairStatistic): CellValue {
  const pairs = columnPairs(left, right);
  return isSpreadsheetErrorValue(pairs) ? pairs : finiteCell(statistic(pairs));
}

/** Whether the pairwise matrix of a table holding a stored column, a row and a column per column plus one each for
 *  headers, is too large to lay out. */
export function pairwiseMatrixTooLarge(columns: readonly ProfileColumn[], hasHeaders: boolean): boolean {
  const side = columns.length + (hasHeaders ? 1 : 0);
  return !columns.every(isLaidOutColumn) && isTooLargeToLayOut(side, side);
}

/** The statistic of every pair of columns, computed once per pair and mirrored, so the matrix is
 *  exactly symmetric (it is its own transpose for `labelled`); the headers above and beside when given. */
function pairwiseMatrix(columns: ProfileColumn[], statistic: PairStatistic, headers?: readonly CellValue[]): CellArray | SpreadsheetError {
  const failed = firstError(columns.flatMap(keptCellsOf)) ?? (headers ? firstError(headers) : undefined);
  if (failed) return failed;
  const upper = columns.map((left, row) => columns.map((right, column) => (column < row ? "" : pairStatisticOf(left, right, statistic))));
  const matrix = upper.map((cells, row) => cells.map((cell, column) => (column < row ? (upper[column]?.[row] ?? cell) : cell)));
  return headers ? labelled(headers, matrix, headers) : matrix;
}

/** CORRMATRIX: the correlation of every pair of columns, over the rows where both hold a number. */
export const correlationMatrix = (columns: ProfileColumn[], method: CorrelationMethod, headers?: readonly CellValue[]): CellArray | SpreadsheetError =>
  pairwiseMatrix(columns, correlationCoefficient(method), headers);

/** COVMATRIX: the covariance of every pair of columns over the rows where both hold a number,
 *  divided by n - 1 (sample, as COVARIANCE.S and pandas' cov) or n (as COVARIANCE.P). */
export const covarianceMatrix = (columns: ProfileColumn[], sample: boolean, headers?: readonly CellValue[]): CellArray | SpreadsheetError =>
  pairwiseMatrix(columns, sample ? sampleCovariance : populationCovariance, headers);
