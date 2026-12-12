/**
 * What a window with no points (a duration window under min_periods 0) answers, as pandas does: its sum and
 * count are 0 and every other aggregation NaN. A LAMBDA is still called on one blank cell, the engine's
 * stand-in for pandas' `apply` on an empty window, as a formula has no empty range to give it.
 */

import { bareName } from "../nameBinding";
import { NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

const ZERO_OVER_NO_POINTS = new Set(["SUM", "COUNT", "COUNTA"]);

/** A number or error to answer, or "call" to call the function on one blank cell. */
export type EmptyWindowAnswer = number | SpreadsheetError | "call";

/** The answer for the function argument as written; `isFunctionName` says whether a bare name is a function's. */
export function emptyWindowAnswer(functionArg: string, isFunctionName: (name: string) => boolean): EmptyWindowAnswer {
  const name = bareName(functionArg);
  if (name === null || !isFunctionName(name)) return "call";
  return ZERO_OVER_NO_POINTS.has(name.toUpperCase()) ? 0 : NA_ERROR;
}
