/**
 * What a window with no points (a duration window under min_periods 0, or a resample period with no dates)
 * answers: its sum and count are 0 and every other aggregation NaN, as pandas' are (except prod, which pandas
 * makes 1; PRODUCT is #N/A here with the rest). A LAMBDA is still called on one blank cell, the engine's
 * stand-in for pandas' `apply` on an empty window, as a formula has no empty range to give it.
 */

import { BLANK_ELEMENT } from "../blankElement";
import { bareName } from "../nameBinding";
import { NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

const ZERO_OVER_NO_POINTS = new Set(["SUM", "COUNT", "COUNTA"]);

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
  return ZERO_OVER_NO_POINTS.has(name.toUpperCase()) ? 0 : NA_ERROR;
}

/** What `windowFunction` answers over a window with no points. */
export const answerOverNoPoints = (windowFunction: WindowFunction): CellValue =>
  windowFunction.empty === "call" ? windowFunction.aggregate([[BLANK_ELEMENT]]) : windowFunction.empty;
