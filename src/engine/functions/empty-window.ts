/**
 * What a window with no points (a duration window under min_periods 0, or a resample period with no dates)
 * answers: its sum and count are 0, its product 1 and every other aggregation NaN, as pandas' are. COUNTBLANK,
 * which pandas lacks, counts the blank cells of nothing as its count of missing values does: 0. A LAMBDA is
 * still called on one blank cell, the engine's stand-in for pandas' `apply` on an empty window, as a formula has
 * no empty range to give it.
 */

import { BLANK_ELEMENT } from "../blankElement";
import { bareName } from "../nameBinding";
import { NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

// pandas' sum, count and prod of nothing, and its count of missing values (COUNTBLANK); every other function is NaN there.
const ANSWER_OVER_NO_POINTS: ReadonlyMap<string, number> = new Map([
  ["SUM", 0],
  ["COUNT", 0],
  ["COUNTA", 0],
  ["COUNTBLANK", 0],
  ["PRODUCT", 1],
]);

/** A number or error to answer, or "call" to call the function on one blank cell. */
export type EmptyWindowAnswer = number | SpreadsheetError | "call";

/** A window function: what it answers over a window's points as a column, and over a window with none. */
export interface WindowFunction {
  aggregate: (column: CellValue[][]) => CellValue;
  empty: EmptyWindowAnswer;
}

/** The answer for the function argument as written; `isFunctionName` says whether a bare name is a function's. */
export function emptyWindowAnswer(functionArg: string, isFunctionName: (name: string) => boolean): EmptyWindowAnswer {
  const name = bareName(functionArg);
  if (name === null || !isFunctionName(name)) return "call";
  return ANSWER_OVER_NO_POINTS.get(name.toUpperCase()) ?? NA_ERROR;
}

/** What `windowFunction` answers over a window with no points. */
export const answerOverNoPoints = (windowFunction: WindowFunction): CellValue =>
  windowFunction.empty === "call" ? windowFunction.aggregate([[BLANK_ELEMENT]]) : windowFunction.empty;
