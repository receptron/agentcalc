/**
 * Heteroskedasticity-robust (HC0–HC3) standard errors of a least-squares fit, as statsmodels'
 * `get_robustcov_results`: the sandwich (XᵀX)⁻¹ Xᵀ diag(ω) X (XᵀX)⁻¹, ω each residual squared, times
 * n / df for HC1, over 1 − h for HC2 and (1 − h)² for HC3, h the observation's leverage. It is built
 * from LINEST's own orthogonalisation, design = basis·R with an unnormalised orthogonal basis of
 * squared lengths D, so (XᵀX)⁻¹ = R⁻¹D⁻¹R⁻ᵀ and h = Σⱼ basisⱼ² / Dⱼ. The middle is the Gram matrix of each
 * observation's score in the coefficients' coordinates, so a variance is a sum of squares.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { orthogonalise, unitUpperInverse, type Regression, type RegressionData } from "./linest-math";
import { inverse } from "./matrix-math";
import { dot } from "./projection";
import { affordableExactDesign, coefficientScores, designRows, givenResiduals, refittedResiduals } from "./exact-scores-math";
import { floatingScores, isSingularToRounding, scaledRows, weightedGram } from "./score-rows-math";

type Read<T> = T | SpreadsheetError;

export type RobustType = "hc0" | "hc1" | "hc2" | "hc3";
export type CovarianceType = "nonrobust" | RobustType;
export const COVARIANCE_TYPES: readonly CovarianceType[] = ["nonrobust", "hc0", "hc1", "hc2", "hc3"];

// 1 − h at or below this is a leverage of 1 to rounding: HC2 and HC3 would divide 0 by 0 there.
export const LEVERAGE_ROUNDING = 1e-10;

/** Each observation's leverage, the diagonal of the hat matrix: Σⱼ basisⱼᵢ² / Dⱼ. */
export const leverages = (basis: readonly number[][], squaredLengths: readonly number[], count: number): number[] =>
  Array.from({ length: count }, (_, row) => basis.reduce((sum, column, j) => sum + (column[row] ?? 0) ** 2 / (squaredLengths[j] ?? 1), 0));

/** ω for each observation's score, which carries its residual already: 1 for HC0, n/df for HC1, and 1/(1 − h) or its
 *  square for HC2 and HC3; HC2 and HC3 with a leverage of 1 have none: #NUM!. */
function scoreWeights(hats: readonly number[], type: RobustType, df: number): Read<number[]> {
  if (type === "hc0") return hats.map(() => 1);
  if (type === "hc1") return hats.map(() => hats.length / df);
  if (hats.some((hat) => 1 - hat <= LEVERAGE_ROUNDING)) return NUM_ERROR;
  const power = type === "hc2" ? 1 : 2;
  return hats.map((hat) => 1 / (1 - hat) ** power);
}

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

/** The robust covariance of the kept coefficients, in the design's order; no residual degrees of freedom, or HC2 and HC3
 *  with a leverage of 1, is #NUM!. Each observation's score is taken into the coefficients' coordinates before its outer
 *  product: exactly where the design can be read so within the work budget, of the response's refitted residuals where
 *  `ys` (the response whose least-squares residuals these are) is given; else in doubles from the basis' coordinates. */
export function robustCovariance(
  design: number[][],
  residuals: readonly number[],
  withConstant: boolean,
  type: RobustType,
  ys?: readonly number[],
): Read<number[][]> {
  const { basis, squaredLengths, r, kept } = orthogonalise(design, withConstant);
  const df = residuals.length - basis.length;
  if (df <= 0) return NUM_ERROR;
  const weights = scoreWeights(leverages(basis, squaredLengths, residuals.length), type, df);
  if (isSpreadsheetErrorValue(weights)) return weights;
  const exact = affordableExactDesign(design, kept, residuals.length, ys ?? residuals, ys !== undefined);
  if (exact === null) return weightedGram(scaledRows(floatingScores(basis, squaredLengths, residuals, unitUpperInverse(r))), weights, basis.length, 1);
  const factors = ys === undefined ? givenResiduals(residuals) : refittedResiduals(exact, ys);
  return weightedGram(coefficientScores(exact, designRows(exact, factors)), weights, basis.length, 1);
}

/** The Wald F that every coefficient from `first` on is 0: bᵀV⁻¹b over their count, as statsmodels'
 *  robust `fvalue`; none to test, or a covariance singular to rounding (a perfect fit, or fewer groups' scores than
 *  tests), is #NUM!. */
export function waldF(coefficients: readonly number[], covariance: readonly number[][], first: number): Read<number> {
  const tested = coefficients.slice(first);
  if (tested.length === 0) return NUM_ERROR;
  const block = covariance.slice(first).map((row) => row.slice(first));
  if (isSingularToRounding(block)) return NUM_ERROR;
  const inverted = inverse(block);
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
/** A covariance of the fit of `ys` on the design, whose least-squares residuals `residuals` are. */
export type CovarianceOf = (design: number[][], residuals: readonly number[], withConstant: boolean, ys: readonly number[]) => Read<number[][]>;

/** A robust covariance and the most restrictions its Wald F can test: a cluster covariance has rank at
 *  most G − 1, so it cannot test more. */
export interface RobustCovariance {
  covarianceOf: CovarianceOf;
  waldRank: number;
}

/** HC0–HC3's covariance, which can test every coefficient. */
export const hcCovariance = (type: RobustType): RobustCovariance => ({
  covarianceOf: (design, residuals, withConstant, ys) => robustCovariance(design, residuals, withConstant, type, ys),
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
 *  fitted one, the constant's column first, and `ys` the response fitted on it. */
export function robustLinestTable(
  table: CellValue[][],
  fit: Regression,
  design: number[][],
  ys: readonly number[],
  { covarianceOf, waldRank }: RobustCovariance,
): CellValue[][] {
  const kept = linestPlaces(fit).filter((place) => place.kept);
  const covariance = covarianceOf(design, fit.residuals, fit.withConstant, ys);
  const errors = [...(table[1] ?? [])];
  kept.forEach((place, index) => {
    errors[place.column] = isSpreadsheetErrorValue(covariance) ? covariance : Math.sqrt(covariance[index]?.[index] ?? 0);
  });
  const coefficients = kept.map((place) => place.coefficient);
  const f = robustF(coefficients, covariance, fit.withConstant ? 1 : 0, waldRank);
  const [fRow = []] = table.slice(3, 4);
  return [table[0] ?? [], errors, table[2] ?? [], [f, ...fRow.slice(1)], ...table.slice(4)];
}
