/**
 * CURVEFIT's answer from a least-squares fit, as scipy's curve_fit gives it without absolute_sigma: each
 * parameter with the square root of its variance in (JᵀJ)⁻¹ · s², s² the residual sum of squares over the
 * degrees of freedom left (n − p). With none left the errors are #DIV/0! (scipy's inf); with JᵀJ singular at
 * the answer, #NUM! (scipy: "covariance of the parameters could not be estimated").
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { LeastSquaresFit } from "./levenberg-marquardt";
import { dot } from "./linear-algebra-math";
import { inverse } from "./matrix-math";

const HEADER = ["parameter", "estimate", "std err"];

/** Each parameter's standard error, or the error every one of them is. */
export function standardErrors({ parameters, residuals, jacobian }: LeastSquaresFit): CellValue[] {
  const freedom = residuals.length - parameters.length;
  if (freedom <= 0) return parameters.map(() => DIV_ZERO_ERROR);
  const covariance = inverse(jacobian.map((left) => jacobian.map((right) => dot(left, right))));
  if (isSpreadsheetErrorValue(covariance)) return parameters.map(() => NUM_ERROR);
  const variance = dot(residuals, residuals) / freedom;
  return covariance.map((row, j) => {
    const error = Math.sqrt((row[j] ?? Number.NaN) * variance);
    return Number.isFinite(error) ? error : NUM_ERROR;
  });
}

/** The header row, then each parameter's name, estimate and standard error. */
export function curveFitTable(names: readonly string[], fit: LeastSquaresFit): CellValue[][] {
  const errors = standardErrors(fit);
  return [HEADER, ...names.map((name, j) => [name, fit.parameters[j] ?? 0, errors[j] ?? NUM_ERROR])];
}
