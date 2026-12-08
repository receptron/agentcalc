/**
 * The rules of DIFF, PCTCHANGE, ROLLING and EXPANDING, as pandas' `diff`, `pct_change`, `rolling` and
 * `expanding` compute them.
 * A point with no earlier point at its distance, or a window with fewer points than asked, is #N/A,
 * where pandas writes NaN. A change from 0 is #DIV/0!, as 0 divided anywhere is, even where pandas
 * writes NaN (from 0 to 0). A change past the largest number is #NUM!, where pandas writes inf.
 */

import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, finiteOrNum, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

/** A number past the largest a cell holds is #NUM!, as Excel answers an overflow. */
export const finiteCell = (value: CellValue): CellValue => (typeof value === "number" ? finiteOrNum(value) : value);

/** Each point combined with the one `periods` before it (after it, for a negative distance). */
function lagged(values: readonly number[], periods: number, combine: (current: number, earlier: number) => CellValue): CellValue[] | SpreadsheetError {
  if (!Number.isInteger(periods)) return NUM_ERROR;
  return values.map((current, index) => {
    const earlier = values[index - periods];
    return earlier === undefined ? NA_ERROR : finiteCell(combine(current, earlier));
  });
}

/** pandas `diff(periods)`: each point less the one `periods` before it. */
export const difference = (values: readonly number[], periods: number): CellValue[] | SpreadsheetError =>
  lagged(values, periods, (current, earlier) => current - earlier);

/** pandas `pct_change(periods)`: each point's change from the one `periods` before it, as a fraction.
 *  From 0 the change is #DIV/0!, 0 to 0 included (pandas writes inf, or NaN from 0 to 0). */
export const percentChange = (values: readonly number[], periods: number): CellValue[] | SpreadsheetError =>
  lagged(values, periods, (current, earlier) => (earlier === 0 ? DIV_ZERO_ERROR : current / earlier - 1));

export interface WindowSpan {
  start: number;
  end: number;
}

/** pandas `rolling(window, min_periods)`: for each point, the points from `window − 1` before it to it,
 *  or null where fewer than `minPeriods` of them exist. The window is a whole number from 1, and
 *  min_periods a whole number from 0 to the window (pandas raises an error otherwise). */
export function rollingWindows(count: number, window: number, minPeriods: number): (WindowSpan | null)[] | SpreadsheetError {
  if (!Number.isInteger(window) || window < 1 || !Number.isInteger(minPeriods) || minPeriods < 0 || minPeriods > window) return NUM_ERROR;
  return Array.from({ length: count }, (_, index) => {
    const start = Math.max(0, index - window + 1);
    return index + 1 - start >= minPeriods ? { start, end: index + 1 } : null;
  });
}

/** pandas `expanding(min_periods)`: for each point, every point up to it, or null where fewer than
 *  `minPeriods` exist. min_periods is a whole number from 0 (pandas raises an error otherwise); past
 *  the series' length it leaves every point without a window, as pandas answers NaN for each. */
export function expandingWindows(count: number, minPeriods: number): (WindowSpan | null)[] | SpreadsheetError {
  if (!Number.isInteger(minPeriods) || minPeriods < 0) return NUM_ERROR;
  return Array.from({ length: count }, (_, index) => (index + 1 >= minPeriods ? { start: 0, end: index + 1 } : null));
}
