/**
 * The fits of RIDGE, LASSO and ELASTICNET at the penalty scales scikit-learn gives them, and the table they
 * spill: the constant and each coefficient, then R² and how many coefficients are not 0.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { RegressionData } from "./linest-math";
import { atDataScale, centred, descend, leastSquares, ridgeWeights, type Centred, type PenaltyFit } from "./penalized-regression-math";
import { dot } from "./projection";

export interface PenaltyRequest {
  data: RegressionData;
  alpha: number;
  /** null for RIDGE's scale; the elastic net's mix of the L1 penalty otherwise. */
  l1Ratio: number | null;
  standardize: boolean;
}

/** The elastic net's weights at scikit-learn's scale, 1/(2n)·‖y − Zw‖² + α·ρ·‖w‖₁ + α·(1 − ρ)/2·‖w‖²; with no
 *  L1 share that is ridge with n·α, solved in closed form. */
export function elasticNetWeights(data: Centred, alpha: number, l1Ratio: number, start: readonly number[]): number[] | SpreadsheetError {
  const rows = data.ys.length;
  if (l1Ratio === 0) return ridgeWeights(data, rows * alpha);
  return descend(data, { l1: alpha * l1Ratio * rows, l2: alpha * (1 - l1Ratio) * rows }, start);
}

/** The fit at alpha (OLS's at 0), or #NUM! for alpha below 0 or l1_ratio outside [0, 1]. */
export function penalizedFit({ data, alpha, l1Ratio, standardize }: PenaltyRequest): PenaltyFit | SpreadsheetError {
  if (alpha < 0 || (l1Ratio !== null && !(l1Ratio >= 0 && l1Ratio <= 1))) return NUM_ERROR;
  if (alpha === 0) return leastSquares(data);
  const prepared = centred(data, standardize);
  const weights =
    l1Ratio === null
      ? ridgeWeights(prepared, alpha)
      : elasticNetWeights(
          prepared,
          alpha,
          l1Ratio,
          prepared.columns.map(() => 0),
        );
  return isSpreadsheetErrorValue(weights) ? weights : atDataScale(weights, prepared);
}

/** The fitted value of each row of `columns`. */
export const predictions = ({ intercept, coefficients }: PenaltyFit, columns: readonly (readonly number[])[], rows: number): number[] =>
  Array.from(
    { length: rows },
    (_, row) =>
      intercept +
      dot(
        coefficients,
        columns.map((column) => column[row] ?? 0),
      ),
  );

/** 1 − RSS/TSS, as scikit-learn's r2_score: y that never varies is 1 when fitted exactly and 0 otherwise. */
function rSquared(fit: PenaltyFit, { ys, columns }: RegressionData): number {
  const mean = ys.reduce((sum, y) => sum + y, 0) / ys.length;
  const fitted = predictions(fit, columns, ys.length);
  const residual = ys.reduce((sum, y, row) => sum + (y - (fitted[row] ?? 0)) ** 2, 0);
  const total = ys.reduce((sum, y) => sum + (y - mean) ** 2, 0);
  if (total === 0) return residual === 0 ? 1 : 0;
  return 1 - residual / total;
}

/** The label and value column: const, each x by name, R-squared and the count of non-zero coefficients. */
export function penaltyTable(fit: PenaltyFit, data: RegressionData, names: readonly CellValue[]): CellValue[][] {
  return [
    ["const", fit.intercept],
    ...fit.coefficients.map((coefficient, index): CellValue[] => [names[index] ?? "", coefficient]),
    ["R-squared", rSquared(fit, data)],
    ["Non-zero", fit.coefficients.filter((coefficient) => coefficient !== 0).length],
  ];
}
