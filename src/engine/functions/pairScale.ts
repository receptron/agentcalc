/**
 * Regression and correlation over data far from 1, by powers of two.
 *
 * Their sums square the data, and a correlation multiplies two such sums: values near 1E300 overflow,
 * and values near 1E-140 underflow to 0.
 * Data whose largest magnitude is past 2^±SAFE_EXPONENT is multiplied by a power of two that brings
 * it near 1, and each answer is multiplied back by that power as often as it scales with the data
 * (a slope with y over x, a correlation not at all). Multiplying by a power of two is exact, and the
 * power's exponent is even, so a square root of a scaled square is exact too: the answer is the
 * same calculation done without the overflow. Data within the range is not touched at all.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { NumericPairs } from "./analysis-math";

type Result = number | SpreadsheetError;

// Checked on both sides by `node --import tsx/esm --test tests/engine/test_pairScale.ts`.
const SAFE_EXPONENT = 240;
// 2^1000 is the largest power of two multiplied in one step, well inside the range of a double.
const STEP_EXPONENT = 1000;

const largestMagnitude = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

/** The even exponent e that `values` are divided by 2^e with, or 0 for values within 2^±SAFE_EXPONENT
 *  (and for all-zero or non-finite ones). */
export function scaleExponent(values: readonly number[]): number {
  const largest = largestMagnitude(values);
  if (largest === 0 || !Number.isFinite(largest)) return 0;
  const exponent = Math.floor(Math.log2(largest));
  if (Math.abs(exponent) <= SAFE_EXPONENT) return 0;
  return exponent - (exponent % 2);
}

/** `value` · 2^exponent, in steps no power of which overflows on its own. */
export function timesPowerOfTwo(value: number, exponent: number): number {
  if (exponent === 0) return value;
  const step = Math.sign(exponent) * Math.min(Math.abs(exponent), STEP_EXPONENT);
  return timesPowerOfTwo(value * 2 ** step, exponent - step);
}

/** `values` divided by 2^exponent. */
export const scaledBy = (values: readonly number[], exponent: number): number[] => values.map((value) => timesPowerOfTwo(value, -exponent));

/** How a statistic of y and x grows with them: an answer in y^yDegree · x^xDegree. */
export interface PairDegrees {
  yDegree: number;
  xDegree: number;
}

/** `result` multiplied back by the powers its data was divided by. */
export function unscaled(result: Result, { yDegree, xDegree }: PairDegrees, yExponent: number, xExponent: number): Result {
  return isSpreadsheetErrorValue(result) ? result : timesPowerOfTwo(result, yDegree * yExponent + xDegree * xExponent);
}

/** `statistic` of pairs, over pairs scaled near 1 when either side is far from it. */
export const pairScaled =
  (statistic: (pairs: NumericPairs) => Result, degrees: PairDegrees) =>
  (pairs: NumericPairs): Result => {
    const [yExponent, xExponent] = [scaleExponent(pairs.ys), scaleExponent(pairs.xs)];
    if (yExponent === 0 && xExponent === 0) return statistic(pairs);
    return unscaled(statistic({ ys: scaledBy(pairs.ys, yExponent), xs: scaledBy(pairs.xs, xExponent) }), degrees, yExponent, xExponent);
  };

/** A least-squares line: through (xCenter + xCenterRemainder, yCenter) with this slope. */
export interface Line {
  yCenter: number;
  slope: number;
  xCenter: number;
  /** The mean of x less xCenter, which is that mean rounded to a double: for x far from 0 against its
   *  spread the rounding is a part of every distance from the center. */
  xCenterRemainder: number;
}

/** The line of pairs, fitted over pairs scaled near 1 when either side is far from it, and given back
 *  at the data's own scale, so a new x is never scaled (it could overflow where the value is finite). */
export const pairScaledLine =
  (lineOf: (pairs: NumericPairs) => Line | SpreadsheetError) =>
  (pairs: NumericPairs): Line | SpreadsheetError => {
    const [yExponent, xExponent] = [scaleExponent(pairs.ys), scaleExponent(pairs.xs)];
    if (yExponent === 0 && xExponent === 0) return lineOf(pairs);
    const line = lineOf({ ys: scaledBy(pairs.ys, yExponent), xs: scaledBy(pairs.xs, xExponent) });
    if (isSpreadsheetErrorValue(line)) return line;
    return {
      yCenter: timesPowerOfTwo(line.yCenter, yExponent),
      slope: timesPowerOfTwo(line.slope, yExponent - xExponent),
      xCenter: timesPowerOfTwo(line.xCenter, xExponent),
      xCenterRemainder: timesPowerOfTwo(line.xCenterRemainder, xExponent),
    };
  };

/** The line's value at x; a flat line is its center everywhere. An x and a center far apart on
 *  either side of 0 differ by more than the largest number, so the difference is then taken in
 *  halves, which halving makes exact, and doubled after the slope has brought it back down. */
export function valueOnLine({ yCenter, slope, xCenter, xCenterRemainder }: Line, x: number): number {
  if (slope === 0) return yCenter;
  const distance = x - xCenter;
  if (Number.isFinite(distance)) return yCenter + slope * (distance - xCenterRemainder);
  return yCenter + slope * (x / 2 - xCenter / 2 - xCenterRemainder / 2) * 2;
}
