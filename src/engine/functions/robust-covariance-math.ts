/**
 * Heteroskedasticity-robust (HC0–HC3) standard errors of a least-squares fit, as statsmodels'
 * `get_robustcov_results`: the sandwich (XᵀX)⁻¹ Xᵀ diag(ω) X (XᵀX)⁻¹, ω each residual squared, times
 * n / df for HC1, over 1 − h for HC2 and (1 − h)² for HC3, h the observation's leverage. It is built
 * from LINEST's own orthogonalisation, design = basis·R with an unnormalised orthogonal basis of
 * squared lengths D, so (XᵀX)⁻¹ = R⁻¹D⁻¹R⁻ᵀ and h = Σⱼ basisⱼ² / Dⱼ.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { orthogonalise, unitUpperInverse, type Regression, type RegressionData } from "./linest-math";
import { inverse } from "./matrix-math";
import { dot } from "./projection";

type Read<T> = T | SpreadsheetError;

export type RobustType = "hc0" | "hc1" | "hc2" | "hc3";
export type CovarianceType = "nonrobust" | RobustType;
export const COVARIANCE_TYPES: readonly CovarianceType[] = ["nonrobust", "hc0", "hc1", "hc2", "hc3"];

// 1 − h at or below this is a leverage of 1 to rounding: HC2 and HC3 would divide 0 by 0 there.
export const LEVERAGE_ROUNDING = 1e-10;

/** Each observation's leverage, the diagonal of the hat matrix: Σⱼ basisⱼᵢ² / Dⱼ. */
export const leverages = (basis: readonly number[][], squaredLengths: readonly number[], count: number): number[] =>
  Array.from({ length: count }, (_, row) => basis.reduce((sum, column, j) => sum + (column[row] ?? 0) ** 2 / (squaredLengths[j] ?? 1), 0));

/** ω for each observation; HC2 and HC3 with a leverage of 1 have none: #NUM!. */
function residualWeights(residuals: readonly number[], hats: readonly number[], type: RobustType, df: number): Read<number[]> {
  const squares = residuals.map((residual) => residual * residual);
  if (type === "hc0") return squares;
  if (type === "hc1") return squares.map((square) => (square * residuals.length) / df);
  if (hats.some((hat) => 1 - hat <= LEVERAGE_ROUNDING)) return NUM_ERROR;
  const power = type === "hc2" ? 1 : 2;
  return squares.map((square, row) => square / (1 - (hats[row] ?? 0)) ** power);
}

/** Each observation's basisⱼᵢ · factorᵢ / Dⱼ taken into the coefficients' coordinates by R⁻¹. Summed there, a
 *  variance is a sum of squares, so a small one is not lost among larger terms that cancel. */
export function coefficientScores(fit: { basis: number[][]; squaredLengths: number[]; r: number[][] }, factors: readonly number[]): number[][] {
  const toCoefficients = unitUpperInverse(fit.r);
  return factors.map((factor, row) => {
    const score = fit.basis.map((column, j) => ((column[row] ?? 0) * factor) / (fit.squaredLengths[j] ?? 1));
    return toCoefficients.map((weights) => dot(weights, score));
  });
}

/** Σᵢ ωᵢ uᵢ uᵢᵀ over the scores u. */
const weightedOuterSum = (scores: readonly number[][], weights: readonly number[], size: number): number[][] =>
  Array.from({ length: size }, (_, j) =>
    Array.from({ length: size }, (_cell, l) => scores.reduce((sum, score, i) => sum + (weights[i] ?? 0) * (score[j] ?? 0) * (score[l] ?? 0), 0)),
  );

/** A·M·Aᵀ. */
export function congruent(a: readonly number[][], m: readonly number[][]): number[][] {
  const am = a.map(
    (row) =>
      m[0]?.map((_, col) =>
        dot(
          row,
          m.map((mRow) => mRow[col] ?? 0),
        ),
      ) ?? [],
  );
  return am.map((row) => a.map((other) => dot(row, other)));
}

/** The robust covariance of the kept coefficients, in the design's order; no residual degrees of
 *  freedom, or HC2 and HC3 with a leverage of 1, is #NUM!. */
export function robustCovariance(design: number[][], residuals: readonly number[], withConstant: boolean, type: RobustType): Read<number[][]> {
  const fit = orthogonalise(design, withConstant);
  const df = residuals.length - fit.basis.length;
  if (df <= 0) return NUM_ERROR;
  const weights = residualWeights(residuals, leverages(fit.basis, fit.squaredLengths, residuals.length), type, df);
  if (isSpreadsheetErrorValue(weights)) return weights;
  return weightedOuterSum(
    coefficientScores(
      fit,
      residuals.map(() => 1),
    ),
    weights,
    fit.basis.length,
  );
}

/** The Wald F that every coefficient from `first` on is 0: bᵀV⁻¹b over their count, as statsmodels'
 *  robust `fvalue`; none to test, or a covariance that has no inverse (a perfect fit), is #NUM!. */
export function waldF(coefficients: readonly number[], covariance: readonly number[][], first: number): Read<number> {
  const tested = coefficients.slice(first);
  if (tested.length === 0) return NUM_ERROR;
  const inverted = inverse(covariance.slice(first).map((row) => row.slice(first)));
  if (isSpreadsheetErrorValue(inverted)) return NUM_ERROR;
  return (
    dot(
      tested,
      inverted.map((row) => dot(row, tested)),
    ) / tested.length
  );
}

/** The design's columns: a constant first when there is one (1s, or WLS's √w), then each x. */
export const designOf = ({ ys, columns }: RegressionData, withConstant: boolean, constant?: readonly number[]): number[][] =>
  withConstant ? [constant ? [...constant] : ys.map(() => 1), ...columns] : columns;

/** A covariance of the kept coefficients from the design, the residuals and whether there is a constant. */
export type CovarianceOf = (design: number[][], residuals: readonly number[], withConstant: boolean) => Read<number[][]>;

/** A robust covariance and the most restrictions its Wald F can test: a cluster covariance has rank at
 *  most G − 1, so it cannot test more. */
export interface RobustCovariance {
  covarianceOf: CovarianceOf;
  waldRank: number;
}

/** HC0–HC3's covariance, which can test every coefficient. */
export const hcCovariance = (type: RobustType): RobustCovariance => ({
  covarianceOf: (design, residuals, withConstant) => robustCovariance(design, residuals, withConstant, type),
  waldRank: Infinity,
});

/** Each design column's LINEST column (x from the last to the first, then the constant) and coefficient. */
function linestPlaces(fit: Regression): { column: number; coefficient: number; kept: boolean }[] {
  const count = fit.coefficients.length;
  const variables = fit.coefficients.map((coefficient, index) => ({ column: count - 1 - index, coefficient, kept: fit.kept[index] ?? false }));
  return fit.withConstant ? [{ column: count, coefficient: fit.intercept, kept: true }, ...variables] : variables;
}

/** The Wald F of the coefficients from `first` on, #NUM! when they are more than the covariance can
 *  test (`waldRank`, at most G − 1 for a cluster covariance). */
export function robustF(coefficients: readonly number[], covariance: Read<number[][]>, first: number, waldRank: number): Read<number> {
  if (isSpreadsheetErrorValue(covariance)) return covariance;
  return coefficients.length - first > waldRank ? NUM_ERROR : waldF(coefficients, covariance, first);
}

/** LINEST's table with stats, its standard errors and F made robust: each kept coefficient's error the
 *  square root of its robust variance, F the Wald test of every coefficient but the constant; a
 *  covariance with no value puts its error in both. A variable left out keeps its 0. `design` is the
 *  fitted one, the constant's column first. */
export function robustLinestTable(table: CellValue[][], fit: Regression, design: number[][], { covarianceOf, waldRank }: RobustCovariance): CellValue[][] {
  const kept = linestPlaces(fit).filter((place) => place.kept);
  const covariance = covarianceOf(design, fit.residuals, fit.withConstant);
  const errors = [...(table[1] ?? [])];
  kept.forEach((place, index) => {
    errors[place.column] = isSpreadsheetErrorValue(covariance) ? covariance : Math.sqrt(covariance[index]?.[index] ?? 0);
  });
  const coefficients = kept.map((place) => place.coefficient);
  const f = robustF(coefficients, covariance, fit.withConstant ? 1 : 0, waldRank);
  const [fRow = []] = table.slice(3, 4);
  return [table[0] ?? [], errors, table[2] ?? [], [f, ...fRow.slice(1)], ...table.slice(4)];
}
