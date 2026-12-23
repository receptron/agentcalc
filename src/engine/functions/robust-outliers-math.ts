/**
 * OUTLIERS' robust methods: Iglewicz and Hoaglin's modified z-score 0.6745·(x − median) / MAD, flagged beyond 3.5,
 * and R pracma's `hampel` filter, each point against the median of the window of k points either side of it and
 * 1.4826 times that window's median absolute deviation, flagged beyond 3 of those; the first and last k points have
 * no full window and are never flagged, as in pracma.
 */

import { DIV_ZERO_ERROR, finiteOrNum, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { medianOf } from "./impute-math";

// Iglewicz and Hoaglin's constant: the normal's upper quartile to four places.
const MODIFIED_Z_FACTOR = 0.6745;
export const MODIFIED_Z_LIMIT = 3.5;
// pracma's hampel: the MAD's scale to a normal standard deviation, as written there.
const HAMPEL_SCALE = 1.4826;
export const HAMPEL_LIMIT = 3;
export const HAMPEL_HALF_WINDOW = 3;
// Full windows × window length, the values the median sorts; past it the call is #NUM!, so a sheet cannot stall.
export const HAMPEL_WORK_LIMIT = 10_000_000;

const absoluteDeviation = (values: readonly number[], centre: number): number => medianOf(values.map((value) => Math.abs(value - centre)));

/** Whether each value's modified z-score passes the threshold; #DIV/0! for every point when the MAD is 0, and #NUM!
 *  for a point whose deviation passes the largest double. */
export function modifiedZFlags(values: readonly number[], threshold: number): CellValue[] | SpreadsheetError {
  if (!(threshold >= 0)) return NUM_ERROR;
  const centre = medianOf(values);
  const spread = absoluteDeviation(values, centre);
  if (spread === 0) return values.map(() => DIV_ZERO_ERROR);
  return values.map((value) => {
    const score = finiteOrNum((MODIFIED_Z_FACTOR * (value - centre)) / spread);
    return typeof score === "number" ? Math.abs(score) > threshold : score;
  });
}

const hampelWork = (count: number, halfWindow: number): number => Math.max(0, count - 2 * halfWindow) * (2 * halfWindow + 1);

/** Whether a point lies more than threshold scaled MADs from its window's median, scaled first as pracma does. */
function hampelFlag(window: readonly number[], value: number, threshold: number): CellValue {
  const centre = medianOf(window);
  const gap = finiteOrNum(Math.abs(value - centre));
  return typeof gap === "number" ? gap > threshold * (HAMPEL_SCALE * absoluteDeviation(window, centre)) : gap;
}

/** Whether each value lies more than threshold scaled MADs from its window's median, k points either side. */
export function hampelFlags(values: readonly number[], threshold: number, halfWindow: number): CellValue[] | SpreadsheetError {
  if (!(threshold >= 0) || !Number.isInteger(halfWindow) || halfWindow < 1) return NUM_ERROR;
  if (hampelWork(values.length, halfWindow) > HAMPEL_WORK_LIMIT) return NUM_ERROR;
  return values.map((value, at) =>
    at < halfWindow || at + halfWindow >= values.length ? false : hampelFlag(values.slice(at - halfWindow, at + halfWindow + 1), value, threshold),
  );
}
