/**
 * Heteroskedasticity-robust (HC0–HC3) standard errors of a least-squares fit, as statsmodels'
 * `get_robustcov_results`: the sandwich (XᵀX)⁻¹ Xᵀ diag(ω) X (XᵀX)⁻¹, ω each residual squared, times
 * n / df for HC1, over 1 − h for HC2 and (1 − h)² for HC3, h the observation's leverage. It is built
 * from LINEST's own orthogonalisation, design = basis·R with an unnormalised orthogonal basis of
 * squared lengths D, so (XᵀX)⁻¹ = R⁻¹D⁻¹R⁻ᵀ and h = Σⱼ basisⱼ² / Dⱼ. Where the caller's score source allows it and
 * the design is within the exact scores' work budget, the middle is instead the Gram matrix of each observation's exact
 * score in the coefficients' coordinates, so a variance is a sum of squares.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { orthogonalise, unitUpperInverse, type Regression, type RegressionData } from "./linest-math";
import type { ScaledRegression } from "./linestScale";
import { inverse } from "./matrix-math";
import { dot } from "./projection";
import { coefficientNumerators, designRows, exactScoreInputs, GIVEN_RESIDUALS, roundedScores, type ScoreSource } from "./exact-scores-math";
import { exactWaldF } from "./exact-wald-math";
import { observationSpan } from "./exact-wald-rank-math";
import { unitWeights, weightedGram } from "./score-rows-math";
import { sourceRankBound } from "./mean-fit-rank-math";
import { waldCovarianceOf, withRobustDoubles, withWaldCovariance, type WaldCovariance } from "./wald-covariance-math";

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

/** The sandwich's middle in the basis' coordinates: Σᵢ ωᵢ basisⱼᵢ basisₗᵢ / (Dⱼ Dₗ). */
const middle = (basis: readonly number[][], squaredLengths: readonly number[], weights: readonly number[]): number[][] =>
  basis.map((left, j) =>
    basis.map(
      (right, l) =>
        dot(
          left.map((value, row) => value * (weights[row] ?? 0)),
          right,
        ) /
        ((squaredLengths[j] ?? 1) * (squaredLengths[l] ?? 1)),
    ),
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

/** The robust covariance of the kept coefficients, in the design's order; no residual degrees of freedom, or HC2 and HC3
 *  with a leverage of 1, is #NUM!. Where `source` allows exact scores and the design is within their work budget, the
 *  middle is the Gram matrix of each observation's exact score in the coefficients' coordinates, weighted by ω with the
 *  residual already in the score; else in the basis' coordinates in doubles. */
export function robustCovariance(
  design: number[][],
  residuals: readonly number[],
  withConstant: boolean,
  type: RobustType,
  source: ScoreSource = GIVEN_RESIDUALS,
): Read<number[][]> {
  const { basis, squaredLengths, r, kept } = orthogonalise(design, withConstant);
  const df = residuals.length - basis.length;
  if (df <= 0) return NUM_ERROR;
  const hats = leverages(basis, squaredLengths, residuals.length);
  const weights = residualWeights(residuals, hats, type, df);
  const scoreWeights = residualWeights(unitWeights(residuals.length), hats, type, df);
  if (isSpreadsheetErrorValue(weights) || isSpreadsheetErrorValue(scoreWeights)) return NUM_ERROR;
  const doubles = congruent(unitUpperInverse(r), middle(basis, squaredLengths, weights));
  const inputs = exactScoreInputs({ design, kept, residuals, source }, residuals.length);
  if (inputs === null) return withRobustDoubles(doubles, sourceRankBound(design, kept, source));
  const sums = designRows(inputs.exact, inputs.factors);
  const numerators = coefficientNumerators(inputs.exact, sums);
  const span = observationSpan(inputs.exact, inputs.factors.integers);
  const wald = { numerators, weights: scoreWeights, factor: 1, coefficients: inputs.coefficients, span, sums: { ...sums, gram: inputs.exact.gram } };
  return withWaldCovariance(weightedGram(roundedScores(numerators), scoreWeights, basis.length, 1), doubles, wald);
}

/** The Wald F that every coefficient from `first` on is 0: bᵀV⁻¹b over their count, as statsmodels'
 *  robust `fvalue`, from the exact scores where the covariance carries them and an exact route is within its work
 *  budget (exact-wald-math.ts); past every budget a block the score rows show singular, or wider than a robust
 *  covariance's proved rank bound (mean-fit-rank-math.ts), is #NUM!, else the doubles' covariance decides, a robust F
 *  there negative, or not finite times `multiplier` (the statistic it becomes), #NUM!; none to test, or a block that has
 *  no inverse (a perfect fit), is #NUM!. */
export function waldF(coefficients: readonly number[], covariance: WaldCovariance, first: number, multiplier = 1): Read<number> {
  const tested = coefficients.slice(first);
  if (tested.length === 0) return NUM_ERROR;
  const exact = covariance.exactWald === undefined ? null : exactWaldF(covariance.exactWald, coefficients, first);
  if (exact !== null) return exact;
  const { robust } = covariance;
  if (robust !== undefined && tested.length > robust.rankBound) return NUM_ERROR;
  const f = doublesWaldF(tested, waldCovarianceOf(covariance), first);
  return robust !== undefined && !isSpreadsheetErrorValue(f) && !(f >= 0 && f * multiplier < Infinity) ? NUM_ERROR : f;
}

/** bᵀV⁻¹b over the count tested, from the covariance in doubles; a block with no inverse is #NUM!. */
function doublesWaldF(tested: readonly number[], covariance: readonly number[][], first: number): Read<number> {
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

/** The design as given and each column's power of two its scaled one was divided by: the exact scores read it in the
 *  fitted units without rounding it there. */
export function unscaledDesign(data: RegressionData, withConstant: boolean, scaled: ScaledRegression): { design: number[][]; powers: number[] } {
  return { design: designOf(data, withConstant), powers: withConstant ? [0, ...scaled.xExponents] : scaled.xExponents };
}

/** A covariance of the kept coefficients from the design, the residuals and whether there is a constant. */
export type CovarianceOf = (design: number[][], residuals: readonly number[], withConstant: boolean, source: ScoreSource) => Read<number[][]>;

/** A robust covariance and the most restrictions its Wald F can test: a cluster covariance has rank at
 *  most G − 1, so it cannot test more. */
export interface RobustCovariance {
  covarianceOf: CovarianceOf;
  waldRank: number;
}

/** HC0–HC3's covariance, which can test every coefficient. */
export const hcCovariance = (type: RobustType): RobustCovariance => ({
  covarianceOf: (design, residuals, withConstant, source) => robustCovariance(design, residuals, withConstant, type, source),
  waldRank: Infinity,
});

/** Each design column's LINEST column (x from the last to the first, then the constant) and coefficient. */
function linestPlaces(fit: Regression): { column: number; coefficient: number; kept: boolean }[] {
  const count = fit.coefficients.length;
  const variables = fit.coefficients.map((coefficient, index) => ({ column: count - 1 - index, coefficient, kept: fit.kept[index] ?? false }));
  return fit.withConstant ? [{ column: count, coefficient: fit.intercept, kept: true }, ...variables] : variables;
}

/** The Wald F of the coefficients from `first` on, #NUM! when they are more than the covariance can
 *  test (`waldRank`, at most G − 1 for a cluster covariance); `multiplier` as waldF's. */
export function robustF(coefficients: readonly number[], covariance: Read<number[][]>, first: number, waldRank: number, multiplier = 1): Read<number> {
  if (isSpreadsheetErrorValue(covariance)) return covariance;
  return coefficients.length - first > waldRank ? NUM_ERROR : waldF(coefficients, covariance, first, multiplier);
}

/** LINEST's table with stats, its standard errors and F made robust: each kept coefficient's error the
 *  square root of its robust variance, F the Wald test of every coefficient but the constant; a
 *  covariance with no value puts its error in both. A variable left out keeps its 0. `design` is the
 *  fitted one, the constant's column first, and `source` where its exact scores come from. */
export function robustLinestTable(
  table: CellValue[][],
  fit: Regression,
  design: number[][],
  source: ScoreSource,
  { covarianceOf, waldRank }: RobustCovariance,
): CellValue[][] {
  const kept = linestPlaces(fit).filter((place) => place.kept);
  const covariance = covarianceOf(design, fit.residuals, fit.withConstant, source);
  const errors = [...(table[1] ?? [])];
  kept.forEach((place, index) => {
    errors[place.column] = isSpreadsheetErrorValue(covariance) ? covariance : Math.sqrt(covariance[index]?.[index] ?? 0);
  });
  const coefficients = kept.map((place) => place.coefficient);
  const f = robustF(coefficients, covariance, fit.withConstant ? 1 : 0, waldRank);
  const [fRow = []] = table.slice(3, 4);
  return [table[0] ?? [], errors, table[2] ?? [], [f, ...fRow.slice(1)], ...table.slice(4)];
}
