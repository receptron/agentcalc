/**
 * The multivariate normal and Student t densities at a point, as scipy's multivariate_normal.pdf and
 * multivariate_t.pdf: worked in logs through the Cholesky factor of the covariance (shape) matrix, which
 * must be positive definite. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { Matrix } from "./matrix-math";
import { definite } from "./multivariate-sample-math";
import { logGamma } from "./special-functions";

type Read<T> = T | SpreadsheetError;

const LOG_2PI = Math.log(2 * Math.PI);

const deviation = (point: readonly number[], centre: readonly number[]): number[] => point.map((value, at) => value - (centre[at] ?? 0));

/** The normal density at each point, or the covariance's refusal. */
export function normalDensities(points: readonly (readonly number[])[], mean: readonly number[], covariance: Matrix): Read<number[]> {
  const factor = definite(covariance);
  if (isSpreadsheetErrorValue(factor)) return factor;
  const k = mean.length;
  return points.map((point) => Math.exp(-0.5 * (k * LOG_2PI + factor.logDeterminant + factor.quadratic(deviation(point, mean)))));
}

/** The Student t density with `df` degrees of freedom at each point; df at or below 0 is #NUM!. */
export function studentDensities(points: readonly (readonly number[])[], location: readonly number[], shape: Matrix, df: number): Read<number[]> {
  if (!(df > 0)) return NUM_ERROR;
  const factor = definite(shape);
  if (isSpreadsheetErrorValue(factor)) return factor;
  const k = location.length;
  const constant = logGamma((df + k) / 2) - logGamma(df / 2) - (k / 2) * Math.log(df * Math.PI) - factor.logDeterminant / 2;
  return points.map((point) => Math.exp(constant - ((df + k) / 2) * Math.log1p(factor.quadratic(deviation(point, location)) / df)));
}
