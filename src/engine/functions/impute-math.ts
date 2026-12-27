/**
 * IMPUTE's rule: a table with each missing cell (a blank or #N/A, as FILLNA reads it) filled from its
 * column, as scikit-learn's SimpleImputer(strategy="mean" | "median" | "most_frequent") or, for "knn",
 * KNNImputer, or for "iterative", IterativeImputer. A column with no known value is left blank, where scikit-learn drops it. Pure.
 */

import { NUM_ERROR, VALUE_ERROR, finiteOrNum, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { donorOrder, knnValue } from "./knn-impute-math";
import { iterativeFill } from "./iterative-impute-math";
import { exactMean } from "./exactMoments";
import { isMissing } from "./series-fill-math";

// knn's exact distance work, rows with a missing cell × rows × (columns + log₂ rows for the ordering);
// past it the call is #NUM!, so a sheet cannot stall on the quadratic search.
export const KNN_WORK_LIMIT = 10_000_000;

// iterative's bound on its work, in iterative-impute-math's units: work at the bound takes a few seconds.
export const ITERATIVE_WORK_LIMIT = 300_000_000;

export type ImputeMethod = "mean" | "median" | "most_frequent" | "knn" | "iterative";
export const IMPUTE_METHODS: readonly ImputeMethod[] = ["mean", "median", "most_frequent", "knn", "iterative"];
export const isImputeMethod = (name: string): name is ImputeMethod => IMPUTE_METHODS.some((method) => method === name);

const widthOf = (rows: CellArray): number => rows.reduce((widest, row) => Math.max(widest, row.length), 0);
const columnOf = (rows: CellArray, column: number): CellValue[] => rows.map((row) => row[column] ?? "");
const knownIn = (cells: readonly CellValue[]): CellValue[] => cells.filter((cell) => !isMissing(cell));

/** The middle of the sorted values, or the mean of the two middles, as numpy's median. */
export function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? Number.NaN;
  if (sorted.length % 2 === 1) return upper;
  const lower = sorted[middle - 1] ?? upper;
  const sum = lower + upper;
  // Halving the sum keeps a subnormal pair's mean; halving each keeps a pair whose sum overflows.
  return Number.isFinite(sum) ? sum / 2 : lower / 2 + upper / 2;
}

const isOrderable = (cells: readonly CellValue[]): cells is number[] | string[] =>
  cells.every((cell) => typeof cell === "number") || cells.every((cell) => typeof cell === "string");

const precedes = (a: number | string, b: number | string): boolean => (typeof a === "number" && typeof b === "number" ? a < b : String(a) < String(b));

/** The most frequent value, the smallest of those tied, as SimpleImputer's most_frequent. */
export function mostFrequentOf(values: readonly (number | string)[]): number | string | undefined {
  const counts = values.reduce((tally, value) => tally.set(value, (tally.get(value) ?? 0) + 1), new Map<number | string, number>());
  const top = [...counts.values()].reduce((most, count) => Math.max(most, count), 0);
  return [...counts]
    .filter(([, count]) => count === top)
    .reduce<number | string | undefined>((best, [value]) => (best === undefined || precedes(value, best) ? value : best), undefined);
}

/** The fill of one column by a simple strategy, or #VALUE! for a value it cannot use. */
function simpleFill(known: readonly CellValue[], method: Exclude<ImputeMethod, "knn" | "iterative">): CellValue {
  if (method === "most_frequent") return isOrderable(known) ? (mostFrequentOf(known) ?? VALUE_ERROR) : VALUE_ERROR;
  const numbers = known.filter((cell) => typeof cell === "number");
  if (numbers.length !== known.length) return VALUE_ERROR;
  return finiteOrNum(method === "mean" ? exactMean(numbers) : medianOf(numbers));
}

/** The cells as numbers, NaN where missing, for knn. */
const numericRows = (rows: CellArray, width: number): number[][] =>
  rows.map((row) => Array.from({ length: width }, (_, column) => row[column] ?? "").map((cell) => (typeof cell === "number" ? cell : Number.NaN)));

/** The table as it is, each row as wide as the widest. */
const padded = (rows: CellArray, width: number): CellArray => rows.map((row) => Array.from({ length: width }, (_, column) => row[column] ?? ""));

/** The first error that is not a missing cell, which is the answer. */
const firstError = (rows: CellArray): SpreadsheetError | undefined =>
  rows.flat().find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell) && !isMissing(cell));

/** Each row's missing cells filled by `fillAt` where their column has a known value. */
function filled(rows: CellArray, width: number, fillAt: (row: number, column: number) => CellValue, hasKnown: readonly boolean[]): CellArray {
  return rows.map((row, at) =>
    Array.from({ length: width }, (_, column) => {
      const cell = row[column] ?? "";
      if (!isMissing(cell)) return cell;
      return hasKnown[column] ? fillAt(at, column) : "";
    }),
  );
}

/** A row's donor order, worked out once however many of its cells are missing; rows are filled in turn,
 *  so only the latest row's order is kept. */
function latestDonorOrder(numbers: readonly (readonly number[])[]): (at: number) => number[] {
  const latest: { at: number; order: number[] } = { at: -1, order: [] };
  return (at) => {
    if (latest.at !== at) Object.assign(latest, { at, order: donorOrder(numbers, at) });
    return latest.order;
  };
}

/** knn's work: rows with a missing cell × rows × (columns + log₂ rows), the last for the ordering. */
export const knnWork = (receivers: number, rowCount: number, width: number): number =>
  receivers * rowCount * (width + (rowCount > 1 ? Math.log2(rowCount) : 0));

const receiverCount = (rows: CellArray, width: number): number =>
  rows.filter((row) => Array.from({ length: width }, (_, column) => row[column] ?? "").some(isMissing)).length;

/** knn over numeric columns: text or a logical among the known values is #VALUE!, too much work #NUM!. */
function knnImputed(rows: CellArray, width: number, columns: readonly CellValue[][], k: number, workLimit: number): CellArray | SpreadsheetError {
  if (columns.some((known) => known.some((cell) => typeof cell !== "number"))) return VALUE_ERROR;
  const receivers = receiverCount(rows, width);
  if (receivers === 0) return padded(rows, width);
  if (knnWork(receivers, rows.length, width) > workLimit) return NUM_ERROR;
  const numbers = numericRows(rows, width);
  const orderOf = latestDonorOrder(numbers);
  const means = columns.map((known) => (known.length > 0 ? exactMean(known.filter((cell) => typeof cell === "number")) : Number.NaN));
  return filled(
    rows,
    width,
    (at, column) => finiteOrNum(knnValue(numbers, orderOf(at), column, k, means[column] ?? Number.NaN)),
    columns.map((known) => known.length > 0),
  );
}

const missingColumnCount = (rows: CellArray, width: number): number =>
  Array.from({ length: width }, (_, column) => column).filter((column) => rows.some((row) => isMissing(row[column] ?? ""))).length;

/** iterative over numeric columns: text or a logical among the known values is #VALUE!, too much work #NUM!. */
function iterativeImputed(rows: CellArray, width: number, columns: readonly CellValue[][], workLimit: number): CellArray | SpreadsheetError {
  if (columns.some((known) => known.some((cell) => typeof cell !== "number"))) return VALUE_ERROR;
  const imputedColumns = missingColumnCount(rows, width);
  if (imputedColumns === 0) return padded(rows, width);
  const fills = iterativeFill(numericRows(rows, width), width, { work: workLimit, fits: 0 });
  if (isSpreadsheetErrorValue(fills)) return fills;
  return filled(
    rows,
    width,
    (at, column) => finiteOrNum(fills[at]?.[column] ?? Number.NaN),
    columns.map((known) => known.length > 0),
  );
}

/** IMPUTE over the body rows: an error other than #N/A is the answer; text or a logical among the known
 *  values is #VALUE! for mean, median, knn and iterative, and for most_frequent unless its column is all text. */
export function imputed(
  rows: CellArray,
  method: ImputeMethod,
  k: number,
  workLimit = method === "iterative" ? ITERATIVE_WORK_LIMIT : KNN_WORK_LIMIT,
): CellArray | SpreadsheetError {
  const failed = firstError(rows);
  if (failed) return failed;
  const width = widthOf(rows);
  const columns = Array.from({ length: width }, (_, column) => knownIn(columnOf(rows, column)));
  const hasKnown = columns.map((known) => known.length > 0);
  if (method === "knn") return knnImputed(rows, width, columns, k, workLimit);
  if (method === "iterative") return iterativeImputed(rows, width, columns, workLimit);
  const fills = columns.map((known) => (known.length > 0 ? simpleFill(known, method) : ""));
  const refused = fills.find(isSpreadsheetErrorValue);
  return refused ?? filled(rows, width, (_, column) => fills[column] ?? "", hasKnown);
}

/** `imputed` of a table too large to lay out, from its stored cells in reading order and its columns' stored cells:
 *  its first error that is not a missing cell, then a method's refusal of a column's known values, else #NUM!, the
 *  cap's answer, for a filled table it could not lay out. */
export function storedImputeRefusal(cells: readonly CellValue[], columns: readonly (readonly CellValue[])[], method: ImputeMethod): SpreadsheetError {
  const failed = cells.find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell) && !isMissing(cell));
  if (failed) return failed;
  const known = columns.map(knownIn);
  if (method === "knn" || method === "iterative") return known.some((cells) => cells.some((cell) => typeof cell !== "number")) ? VALUE_ERROR : NUM_ERROR;
  return known.map((cells) => (cells.length > 0 ? simpleFill(cells, method) : "")).find(isSpreadsheetErrorValue) ?? NUM_ERROR;
}
