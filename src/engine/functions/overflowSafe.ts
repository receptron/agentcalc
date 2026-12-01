/**
 * A statistic of values near the largest number, calculated where its own arithmetic overflows.
 *
 * The mean of 1E308 and 1E308 is 1E308, but summing first overflows to Infinity. A statistic that
 * scales with its values (a mean, a median, a deviation) is the same statistic of the values divided
 * by their largest magnitude, multiplied back; one that does not (skewness, kurtosis) is simply that
 * of the divided values. Only an answer that came out Infinity or NaN is recalculated, so every
 * answer that was finite stays exactly as it was. An answer too large for a number stays non-finite,
 * and the function's caller makes it #NUM!.
 */

import type { SpreadsheetError } from "../spreadsheet-errors";

type Result = number | SpreadsheetError;

/** How the statistic grows with its values: 0 not at all, 1 in proportion, 2 with their square. */
export type ScaleDegree = 0 | 1 | 2;

const largestMagnitude = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

/** `value` multiplied by `scale` once per degree, one multiplication at a time so a square of the
 *  scale is never formed on its own. */
const scaledBack = (value: number, scale: number, degree: ScaleDegree): number =>
  Array.from({ length: degree }).reduce<number>((scaledValue) => scaledValue * scale, value);

/** `statistic`, recalculated over the values divided by their largest magnitude when its answer is
 *  Infinity or NaN. */
export const overflowSafe =
  <R extends Result>(statistic: (values: number[]) => R, degree: ScaleDegree) =>
  (values: number[]): R | number => {
    const direct = statistic(values);
    if (typeof direct !== "number" || Number.isFinite(direct)) return direct;
    const scale = largestMagnitude(values);
    if (scale === 0 || !Number.isFinite(scale)) return direct;
    const reduced = statistic(values.map((value) => value / scale));
    return typeof reduced === "number" ? scaledBack(reduced, scale, degree) : reduced;
  };
