/**
 * Least squares for estimators that refuse a rank-deficient design, as linearmodels does: the
 * coefficients by LINEST's orthogonalisation, #NUM! when a column is collinear with those before it,
 * and linearmodels' three covariances (unadjusted, heteroskedasticity-robust and clustered) before
 * the estimator's own scale.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { inverseNormal, scoreCovariance, type ScoreRule } from "./cluster-hac-covariance-math";
import { orthogonalise, unitUpperInverse } from "./linest-math";
import { dot, projectedOut } from "./projection";

type Read<T> = T | SpreadsheetError;

/** The covariance type and, for clustered, each observation's group index and the group count. */
export type PanelCovariance = { kind: "unadjusted" } | { kind: "robust" } | { kind: "clustered"; groups: readonly number[]; count: number };

/** The coefficients of y on the design's columns; a column collinear with the ones before it is #NUM!. */
export function fullRankCoefficients(design: number[][], ys: readonly number[], withConstant: boolean): Read<number[]> {
  const { basis, squaredLengths, r, kept } = orthogonalise(design, withConstant);
  if (!kept.every(Boolean)) return NUM_ERROR;
  const { shares } = projectedOut(basis, squaredLengths, ys);
  return unitUpperInverse(r).map((row) => dot(row, shares));
}

/** The coefficients and y's residual from its projection, which no rounding of the coefficients enters; a collinear
 *  column is #NUM!. */
export function fullRankFit(design: number[][], ys: readonly number[], withConstant: boolean): Read<{ coefficients: number[]; residuals: number[] }> {
  const { basis, squaredLengths, r, kept } = orthogonalise(design, withConstant);
  if (!kept.every(Boolean)) return NUM_ERROR;
  const { shares, residual } = projectedOut(basis, squaredLengths, ys);
  return { coefficients: unitUpperInverse(r).map((row) => dot(row, shares)), residuals: residual };
}

/** Each y less Σ coefficientⱼ·columnⱼ. */
export const residualsOf = (ys: readonly number[], columns: readonly number[][], coefficients: readonly number[]): number[] =>
  ys.map((y, row) => y - columns.reduce((sum, column, j) => sum + (coefficients[j] ?? 0) * (column[row] ?? 0), 0));

const scaled = (matrix: number[][], factor: number): number[][] => matrix.map((row) => row.map((value) => value * factor));

/** (XᵀX)⁻¹ times Σe²/`divisor` for unadjusted; the sandwich of the scores (summed per group when
 *  clustered) for the rest, unscaled. `ys` is the response whose least-squares residuals on the design these are, or
 *  null where they are another fit's (IV's structural residuals). */
export function baseCovariance(
  design: number[][],
  residuals: readonly number[],
  withConstant: boolean,
  type: PanelCovariance,
  divisor: number,
  ys: readonly number[] | null,
): Read<number[][]> {
  if (type.kind === "unadjusted") return scaled(inverseNormal(design, withConstant), dot([...residuals], [...residuals]) / divisor);
  const rule: ScoreRule =
    type.kind === "robust" ? { kind: "hac", maxLags: 0, corrected: false } : { kind: "cluster", groups: type.groups, count: type.count, corrected: false };
  return scoreCovariance(design, residuals, withConstant, rule, ys === null ? { kind: "given" } : { kind: "refit", ys });
}

/** A covariance times a factor, its error kept. */
export const scaledCovariance = (covariance: Read<number[][]>, factor: number): Read<number[][]> =>
  isSpreadsheetErrorValue(covariance) ? covariance : scaled(covariance, factor);

/** 1 − Σe² over the total sum of squares, about the mean with a constant (Σy² without); a total of 0
 *  is #NUM!. */
export function rSquaredOf(ys: readonly number[], residuals: readonly number[], withConstant: boolean): Read<number> {
  const mean = withConstant ? ys.reduce((sum, y) => sum + y, 0) / ys.length : 0;
  const total = ys.reduce((sum, y) => sum + (y - mean) ** 2, 0);
  return total === 0 ? NUM_ERROR : 1 - dot([...residuals], [...residuals]) / total;
}
