/**
 * OLS.INFLUENCE's rules, as statsmodels' `OLSInfluence(fit).summary_frame()` (its dfbetas aside): for
 * each observation of a least-squares fit, Cook's distance, the internally studentized residual, the
 * leverage, DFFITS from it, the externally studentized residual (s from the fit without the
 * observation) and DFFITS from that. The leverage is the one HC2 and HC3 use, from LINEST's own
 * orthogonalisation; every answer is free of scale, so the scaled data's are the data's own.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fitRegression, orthogonalise, type RegressionData } from "./linest-math";
import { scaledRegression } from "./linestScale";
import { leverages, LEVERAGE_ROUNDING } from "./robust-covariance-math";

export const INFLUENCE_HEADER: CellValue[] = ["cooks_d", "standard_resid", "hat_diag", "dffits_internal", "student_resid", "dffits"];

/** One observation's residual and leverage, with the fit's sum of squared residuals, its residual
 *  degrees of freedom and the coefficients it fitted. */
export interface Observation {
  residual: number;
  leverage: number;
  squaredResiduals: number;
  df: number;
  coefficientCount: number;
}

/** A value, or #NUM! where it has none (a division by 0). */
const finiteOr = (value: number): CellValue => (Number.isFinite(value) ? value : NUM_ERROR);

/** e / (s√(1 − h)) for a residual variance s². */
const studentized = (residual: number, variance: number, room: number): number => residual / Math.sqrt(variance * room);

/** The observation's row: cooks_d, standard_resid, hat_diag, dffits_internal, student_resid, dffits. */
export function influenceRow({ residual, leverage, squaredResiduals, df, coefficientCount }: Observation): CellValue[] {
  const room = 1 - leverage;
  const usable = room > LEVERAGE_ROUNDING;
  const internal = usable && df > 0 ? studentized(residual, squaredResiduals / df, room) : Number.NaN;
  const leftOut = (squaredResiduals - (residual * residual) / room) / (df - 1);
  const external = usable && df > 1 ? studentized(residual, Math.max(leftOut, 0), room) : Number.NaN;
  const reach = Math.sqrt(leverage / room);
  const cooks = (internal * internal * leverage) / (coefficientCount * room);
  return [cooks, internal, leverage, internal * reach, external, external * reach].map(finiteOr);
}

/** The observations of a fit over the data: each one's residual and leverage, in data order. */
export function observations(data: RegressionData, withConstant: boolean): Observation[] {
  const scaled = scaledRegression(data).data;
  const { residuals } = fitRegression(scaled, withConstant);
  const design = withConstant ? [scaled.ys.map(() => 1), ...scaled.columns] : scaled.columns;
  const { basis, squaredLengths } = orthogonalise(design, withConstant);
  const hats = leverages(basis, squaredLengths, residuals.length);
  const squaredResiduals = residuals.reduce((sum, residual) => sum + residual * residual, 0);
  const df = residuals.length - basis.length;
  return residuals.map((residual, row) => ({ residual, leverage: hats[row] ?? 0, squaredResiduals, df, coefficientCount: basis.length }));
}

/** OLS.INFLUENCE: the header, then one row per observation. */
export const influenceTable = (data: RegressionData, withConstant: boolean): CellValue[][] => [
  INFLUENCE_HEADER,
  ...observations(data, withConstant).map(influenceRow),
];
