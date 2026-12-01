/**
 * The rules of ZSCORE and OUTLIERS, as pandas computes them: a z-score is `(x − mean) / std` with the
 * sample standard deviation (pandas' `std()`, ddof 1); the quartiles are pandas' `quantile`, linear
 * between neighbours as PERCENTILE.INC is.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, finiteOrNum, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { percentileInclusive } from "./analysis-math";

const LOWER_QUARTILE = 0.25;
const UPPER_QUARTILE = 0.75;
export const IQR_FENCE = 1.5;
export const ZSCORE_LIMIT = 3;
export type OutlierMethod = "iqr" | "zscore";

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Each value's distance from the mean in sample standard deviations; #DIV/0! for every point when
 *  there are fewer than two values or they are all equal (pandas writes NaN), and #NUM! when the mean
 *  or the spread passes the largest number, as Excel answers an overflow. */
export function zScores(values: readonly number[]): CellValue[] {
  const centre = mean(values);
  const squares = values.reduce((sum, value) => sum + (value - centre) ** 2, 0);
  const deviation = Math.sqrt(squares / (values.length - 1));
  if (!Number.isFinite(centre) || deviation === Number.POSITIVE_INFINITY) return values.map(() => NUM_ERROR);
  if (!(deviation > 0)) return values.map(() => DIV_ZERO_ERROR);
  return values.map((value) => finiteOrNum((value - centre) / deviation));
}

/** Whether each value lies outside the fences: beyond `threshold` interquartile ranges from the
 *  quartiles, or beyond `threshold` standard deviations from the mean. A negative threshold is #NUM!,
 *  and so is each point where the measure itself passes the largest number. */
export function outlierFlags(values: readonly number[], method: OutlierMethod, threshold: number): CellValue[] | SpreadsheetError {
  if (!(threshold >= 0)) return NUM_ERROR;
  if (method === "zscore") return zScores(values).map((score) => (typeof score === "number" ? Math.abs(score) > threshold : score));
  const lower = percentileInclusive([...values], LOWER_QUARTILE);
  const upper = percentileInclusive([...values], UPPER_QUARTILE);
  if (typeof lower !== "number" || typeof upper !== "number") return NUM_ERROR;
  const fence = finiteOrNum(threshold * (upper - lower));
  if (typeof fence !== "number") return values.map(() => fence);
  return values.map((value) => value < lower - fence || value > upper + fence);
}
