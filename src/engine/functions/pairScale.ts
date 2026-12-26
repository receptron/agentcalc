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
import type { NumericPairs } from "./numericPairs";
import { timesPowerOfTwo } from "./scaledNumber";
import { bitLength, dyadicOf } from "./dyadic-sum-math";

type Result = number | SpreadsheetError;

// Checked on both sides by `node --import tsx/esm --test tests/engine/test_pairScale.ts`.
const SAFE_EXPONENT = 240;

const largestMagnitude = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

/** The binary exponent of the largest of `values`, or null for all-zero or non-finite ones. */
function largestExponent(values: readonly number[]): number | null {
  const largest = largestMagnitude(values);
  return largest === 0 || !Number.isFinite(largest) ? null : Math.floor(Math.log2(largest));
}

const evenBelow = (exponent: number): number => exponent - (exponent % 2);

/** The even exponent e that `values` are divided by 2^e with, or 0 for values within 2^±SAFE_EXPONENT
 *  (and for all-zero or non-finite ones). */
export function scaleExponent(values: readonly number[]): number {
  const exponent = largestExponent(values);
  return exponent === null || Math.abs(exponent) <= SAFE_EXPONENT ? 0 : evenBelow(exponent);
}

/** The even exponent e that brings `values` only to the edge of 2^±SAFE_EXPONENT divided by 2^e, or 0 within it: the
 *  smallest shift that keeps their products in range, so values far below the largest keep their digits. */
export function headroomExponent(values: readonly number[]): number {
  const exponent = scaleExponent(values);
  return exponent > 0 ? exponent - SAFE_EXPONENT : exponent < 0 ? exponent + SAFE_EXPONENT : 0;
}

/** The even exponent e that brings the largest of `values` to the top of 2^±SAFE_EXPONENT divided by 2^e, whatever its
 *  size: values far below it then keep their reciprocals in range. 0 for all-zero or non-finite ones. */
export function raisedExponent(values: readonly number[]): number {
  const exponent = largestExponent(values);
  return exponent === null ? 0 : evenBelow(exponent - SAFE_EXPONENT);
}

/** The even exponent e that brings `values` near 1 divided by 2^e, whatever their size; 0 for all-zero or
 *  non-finite ones. */
export function nearOneExponent(values: readonly number[]): number {
  const exponent = largestExponent(values);
  return exponent === null ? 0 : evenBelow(exponent);
}

// The power of the smallest double's one bit.
const SMALLEST_BIT_POWER = -1074;

/** The power of a finite nonzero value's lowest set bit. */
function lowestBitPower(value: number): number {
  const { integer, power } = dyadicOf(value);
  const magnitude = integer < 0n ? -integer : integer;
  return power + bitLength(magnitude & -magnitude) - 1;
}

/** nearOneExponent's, backed off toward the largest even exponent that divides every value exactly. */
export function exactNearOneExponent(values: readonly number[]): number {
  const exponent = nearOneExponent(values);
  if (exponent <= 0) return exponent;
  const lowest = values.reduce((least, value) => (value === 0 || !Number.isFinite(value) ? least : Math.min(least, lowestBitPower(value))), Infinity);
  return Number.isFinite(lowest) ? Math.min(exponent, evenBelow(lowest - SMALLEST_BIT_POWER)) : exponent;
}

/** exactNearOneExponent's, but never below headroomExponent's, which keeps the largest value's products in range: a
 *  division that rounds an entry near the smallest double erases or moves it, and with it a count fit's information,
 *  while an entry the headroom shift still rounds lies below the largest by more than the doubles span, and its square
 *  past them. */
export function losslessNearOneExponent(values: readonly number[]): number {
  const exponent = nearOneExponent(values);
  return exponent <= 0 ? exponent : Math.max(exactNearOneExponent(values), headroomExponent(values));
}

/** A value fitted over a column divided by 2^exponent, back in the column's own units: an exact step. */
export const inColumnUnits = (value: number, exponents: readonly number[], column: number): number => timesPowerOfTwo(value, -(exponents[column] ?? 0));

/** Each column's power of two near 1, over rows that hold one value per column. */
export const rowColumnExponents = (rows: readonly (readonly number[])[]): number[] =>
  (rows[0] ?? []).map((_, column) => nearOneExponent(rows.map((row) => row[column] ?? 0)));

/** One row's values, each divided by its column's power of two: an exact step. */
export const scaledRow = (row: readonly number[], exponents: readonly number[]): number[] =>
  row.map((value, column) => timesPowerOfTwo(value, -(exponents[column] ?? 0)));

/** `values` divided by 2^exponent. */
export const scaledBy = (values: readonly number[], exponent: number): number[] => values.map((value) => timesPowerOfTwo(value, -exponent));

/** How a statistic of y and x grows with them: an answer in y^yDegree · x^xDegree. */
export interface PairDegrees {
  yDegree: number;
  xDegree: number;
}

/** `result` multiplied back by the powers its data was divided by. */
function unscaled(result: Result, { yDegree, xDegree }: PairDegrees, yExponent: number, xExponent: number): Result {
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
