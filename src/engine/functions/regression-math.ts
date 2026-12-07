/**
 * Pure rules for the regression and covariance functions (FORECAST.LINEAR, TREND, STEYX,
 * COVARIANCE.S/.P), separated from the range-reading handlers so they can be tested directly.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, REF_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isRangeNumber } from "../numericCoercion";
import { toNumber } from "../registry";
import type { CellValue } from "../types";
import { deviationsFrom, mean, meanRemainder, slope, sumOfCrossDeviations, sumOfSquaredDeviations } from "./analysis-math";
import type { NumericPairs } from "./numericPairs";
import { correctedSumOfSquares } from "./centredDeviations";
import { pairScaled, pairScaledLine, valueOnLine, type Line } from "./pairScale";

const MIN_STEYX_PAIRS = 3;
const MIN_SAMPLE_PAIRS = 2;

/** FORECAST.LINEAR: the least-squares line's value at `x`. Ranges with no pair of numbers are
 *  #N/A, as Excel answers for empty ranges; an x that never varies has no line: #DIV/0!. */
export function forecastLinear(pairs: NumericPairs, x: number): number | SpreadsheetError {
  const line = forecastLine(pairs);
  return isSpreadsheetErrorValue(line) ? line : valueOnLine(line, x);
}

const forecastLine = pairScaledLine((pairs: NumericPairs): Line | SpreadsheetError => {
  if (pairs.ys.length === 0) return NA_ERROR;
  const fitted = slope(pairs);
  return typeof fitted === "number" ? { ...centersOf(pairs), slope: fitted } : fitted;
});

/** The centers a least-squares line passes through: the means of y and x, with x's rounding kept. */
function centersOf({ ys, xs }: NumericPairs): Omit<Line, "slope"> {
  const xCenter = mean(xs);
  return { yCenter: mean(ys), xCenter, xCenterRemainder: meanRemainder(xs, xCenter) };
}

/** STEYX: the standard error of the y predicted by the least-squares line. */
export const standardErrorOfEstimate = pairScaled(standardErrorOf, { yDegree: 1, xDegree: 0 });

function standardErrorOf(pairs: NumericPairs): number | SpreadsheetError {
  const count = pairs.ys.length;
  if (count === 0) return NA_ERROR;
  const xSpread = sumOfSquaredDeviations(pairs.xs);
  if (count < MIN_STEYX_PAIRS || xSpread === 0) return DIV_ZERO_ERROR;
  // Each residual is summed rather than taken as Syy − Sxy²/Sxx, which cancels to noise for a close fit.
  const fittedSlope = sumOfCrossDeviations(pairs) / xSpread;
  const [yDeviations, xDeviations] = [deviationsFrom(pairs.ys, mean(pairs.ys)), deviationsFrom(pairs.xs, mean(pairs.xs))];
  const residuals = yDeviations.map((yDeviation, index) => yDeviation - fittedSlope * (xDeviations[index] ?? 0));
  return Math.sqrt(correctedSumOfSquares(residuals) / (count - 2));
}

/** COVARIANCE.P: the mean product of the deviations, divided by n. */
export const populationCovariance = pairScaled(
  (pairs: NumericPairs): number | SpreadsheetError => (pairs.ys.length === 0 ? DIV_ZERO_ERROR : sumOfCrossDeviations(pairs) / pairs.ys.length),
  { yDegree: 1, xDegree: 1 },
);

/** COVARIANCE.S: divided by n - 1, so it needs two pairs. */
export const sampleCovariance = pairScaled(
  (pairs: NumericPairs): number | SpreadsheetError =>
    pairs.ys.length < MIN_SAMPLE_PAIRS ? DIV_ZERO_ERROR : sumOfCrossDeviations(pairs) / (pairs.ys.length - 1),
  { yDegree: 1, xDegree: 1 },
);

/** The positions 1..n, TREND's known_x when it is omitted. */
export const defaultKnownXs = (count: number): number[] => Array.from({ length: count }, (_, index) => index + 1);

/**
 * TREND at one new x. Unlike FORECAST it reads the ranges whole, as LINEST does: ranges of
 * different sizes are #REF!, an error cell is that error, and a blank or text cell (digit text too) is #VALUE!
 * rather than a skipped row. With a constant, an x that never varies is collinear with it and is
 * dropped, as LINEST drops it, leaving the mean of y; through the origin only an all-zero x is.
 */
export function trendAt(knownYs: CellValue[], knownXs: CellValue[], newX: number, withConstant: boolean): number | SpreadsheetError {
  if (knownYs.length !== knownXs.length) return REF_ERROR;
  const cells = [...knownYs, ...knownXs];
  const firstError = cells.find(isSpreadsheetErrorValue);
  if (firstError) return firstError;
  if (knownYs.length === 0 || !cells.every(isRangeNumber)) return VALUE_ERROR;
  const pairs = { ys: knownYs.map(toNumber), xs: knownXs.map(toNumber) };
  const line = withConstant ? lineWithConstant(pairs) : lineThroughOrigin(pairs);
  return isSpreadsheetErrorValue(line) ? line : valueOnLine(line, newX);
}

/** TREND's line with a constant; an x that never varies is dropped, leaving the mean of y. */
const lineWithConstant = pairScaledLine((pairs: NumericPairs): Line => {
  const xSpread = sumOfSquaredDeviations(pairs.xs);
  return { ...centersOf(pairs), slope: xSpread === 0 ? 0 : sumOfCrossDeviations(pairs) / xSpread };
});

/** TREND's line through the origin; only an all-zero x has none, leaving 0. */
const lineThroughOrigin = pairScaledLine(({ ys, xs }: NumericPairs): Line => {
  const xSquares = xs.reduce((sum, x) => sum + x * x, 0);
  const products = ys.reduce((sum, y, index) => sum + y * (xs[index] ?? 0), 0);
  return { yCenter: 0, slope: xSquares === 0 ? 0 : products / xSquares, xCenter: 0, xCenterRemainder: 0 };
});
