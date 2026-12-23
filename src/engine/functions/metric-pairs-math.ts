/**
 * How the model metrics read their two lists: actual and predicted values paired by position, a
 * pair with a blank cell left out, and the cells read as labels or as numbers. Pure.
 */

import { CALC_ERROR, isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { cellAt, denseCells, type SparseCells } from "../sparseCells";
import type { CellValue } from "../types";

export interface MetricPairs {
  actual: CellValue[];
  predicted: CellValue[];
}

/** A class label: a number or a text; TRUE and FALSE read as 1 and 0. */
export type Label = number | string;

const firstError = (cells: readonly CellValue[]): SpreadsheetError | undefined => cells.find((cell) => isSpreadsheetErrorValue(cell));

/** The pairs two lists share by position, a pair with a blank cell left out: the first error among
 *  the cells (before a length mismatch, as RSQ and CORREL answer), #N/A for lists of different
 *  lengths, and #CALC! when no pair is left. */
export const metricPairs = (actual: readonly CellValue[], predicted: readonly CellValue[]): MetricPairs | SpreadsheetError =>
  storedMetricPairs(denseCells(actual), denseCells(predicted));

/** `metricPairs` over two lists kept as their stored cells (sparseCells.ts): a place neither list keeps is blank,
 *  so the pairs are found among the places `actual` keeps without laying out either list. */
export function storedMetricPairs(actual: SparseCells, predicted: SparseCells): MetricPairs | SpreadsheetError {
  const failed = firstError(actual.values) ?? firstError(predicted.values);
  if (failed) return failed;
  if (actual.size !== predicted.size) return NA_ERROR;
  const predictedAt = cellAt(predicted);
  const kept = actual.places.flatMap((place, index) => pairAt(actual.values[index] ?? "", predictedAt(place)));
  if (kept.length === 0) return CALC_ERROR;
  return { actual: kept.map(([cell]) => cell), predicted: kept.map(([, cell]) => cell) };
}

const pairAt = (actual: CellValue, predicted: CellValue): [CellValue, CellValue][] => (actual === "" || predicted === "" ? [] : [[actual, predicted]]);

export const labelOf = (cell: CellValue): Label | null => {
  if (typeof cell === "boolean") return Number(cell);
  return typeof cell === "number" || typeof cell === "string" ? cell : null;
};

/** The cells as labels, TRUE and FALSE as 1 and 0; #VALUE! for anything else. */
export function labelsOf(cells: readonly CellValue[]): Label[] | SpreadsheetError {
  const labels = cells.map(labelOf);
  return labels.every((label): label is Label => label !== null) ? labels : VALUE_ERROR;
}

/** The cells as numbers; #VALUE! for text or a logical among them. */
export const numbersOf = (cells: readonly CellValue[]): number[] | SpreadsheetError =>
  cells.every((cell): cell is number => typeof cell === "number") ? [...cells] : VALUE_ERROR;
