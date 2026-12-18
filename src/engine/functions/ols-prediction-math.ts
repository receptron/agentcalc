/**
 * OLS.PREDICT's rules, as statsmodels' `get_prediction(exog).summary_frame(alpha)` of a least-squares
 * fit: at each x the fitted mean, its standard error s·√q, the mean's interval and the interval for
 * a new observation (whose variance adds s²), both from Student's t over the residual degrees of
 * freedom. q = x̃ᵀ(XᵀX)⁻¹x̃ comes from LINEST's own orthogonalisation (design = basis·R, the basis of
 * squared lengths D): Σⱼ (R⁻ᵀx̃)ⱼ² / Dⱼ, a sum of squares, over the design columns LINEST kept.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { studentReach, twoTailCritical } from "./student-reach-math";
import { fitRegression, orthogonalise, predict, unitUpperInverse, type Regression, type RegressionData } from "./linest-math";
import { scaledRegression } from "./linestScale";
import { timesPowerOfTwo } from "./scaledNumber";

export const PREDICTION_HEADER: CellValue[] = ["mean", "mean_se", "mean_ci_lower", "mean_ci_upper", "obs_ci_lower", "obs_ci_upper"];
export const DEFAULT_ALPHA = 0.05;
// The cells of a row after the mean.
const SPREAD_CELLS = PREDICTION_HEADER.length - 1;

/** What a prediction needs: the fit over the scaled data, R⁻¹ and D over its kept design columns, which places of the design were kept, s² of the scaled data, the residual
 *  degrees of freedom and the exponents the scaling divided y and each x by. */
export interface PredictionModel {
  fit: Regression;
  inverse: number[][];
  squaredLengths: number[];
  keptPlaces: number[];
  variance: number;
  df: number;
  yExponent: number;
  xExponents: number[];
}

/** alpha strictly between 0 and 1, or #NUM!. */
export const alphaOrError = (alpha: number): number | SpreadsheetError => (alpha > 0 && alpha < 1 ? alpha : NUM_ERROR);

const designOf = ({ ys, columns }: RegressionData, withConstant: boolean): number[][] => (withConstant ? [ys.map(() => 1), ...columns] : columns);

/** The fit over the data, LINEST's, with what its predictions' spread needs. */
export function predictionModel(data: RegressionData, withConstant: boolean): PredictionModel {
  const scaled = scaledRegression(data);
  const fit = fitRegression(scaled.data, withConstant);
  const { squaredLengths, r, kept } = orthogonalise(designOf(scaled.data, withConstant), withConstant);
  const keptPlaces = kept.flatMap((isKept, place) => (isKept ? [place] : []));
  const df = data.ys.length - keptPlaces.length;
  const variance = df > 0 ? fit.residuals.reduce((sum, residual) => sum + residual * residual, 0) / df : Number.NaN;
  return {
    fit,
    inverse: unitUpperInverse(r),
    squaredLengths,
    keptPlaces,
    variance,
    df,
    yExponent: scaled.yExponent,
    xExponents: scaled.xExponents,
  };
}

/** x̃ᵀ(XᵀX)⁻¹x̃ at one point of the scaled data's design (kept columns only). */
function quadraticForm({ inverse, squaredLengths }: PredictionModel, point: readonly number[]): number {
  return squaredLengths.reduce((sum, length, j) => {
    const projected = point.reduce((total, value, k) => total + value * (inverse[k]?.[j] ?? 0), 0);
    return sum + (projected * projected) / length;
  }, 0);
}

/** The point's x values at the scaled data's scale. */
const scaledXs = (model: PredictionModel, xs: readonly number[]): number[] => xs.map((x, index) => timesPowerOfTwo(x, -(model.xExponents[index] ?? 0)));

/** The point's row of the scaled design, kept columns only: the constant's 1 first when there is one. */
function scaledPoint(model: PredictionModel, xs: readonly number[]): number[] {
  const design = model.fit.withConstant ? [1, ...xs] : [...xs];
  return model.keptPlaces.map((place) => design[place] ?? 0);
}

const finiteOr = (value: number): number | SpreadsheetError => (Number.isFinite(value) ? value : NUM_ERROR);

/** One row of the summary frame at xs (one value per variable): the mean, mean_se and the two
 *  intervals; no residual degrees of freedom leaves only the mean. */
export function predictionRow(model: PredictionModel, xs: readonly number[], alpha: number): CellValue[] {
  const scaled = scaledXs(model, xs);
  // Predicted at the scaled data's scale and multiplied back once: a coefficient multiplied back
  // alone (y over its x) can overflow where the prediction does not.
  const mean = finiteOr(timesPowerOfTwo(predict(model.fit, scaled), model.yExponent));
  if (isSpreadsheetErrorValue(mean) || model.df <= 0) return [mean, ...Array.from({ length: SPREAD_CELLS }, () => NUM_ERROR)];
  const q = quadraticForm(model, scaledPoint(model, scaled));
  const [meanSe, obsSe] = [q, 1 + q].map((share) => timesPowerOfTwo(Math.sqrt(model.variance * share), model.yExponent));
  const critical = twoTailCritical(alpha, model.df);
  const intervals = [meanSe ?? 0, obsSe ?? 0].flatMap((se) => {
    const reach = studentReach(critical, se);
    return [mean - reach, mean + reach];
  });
  return [mean, ...[meanSe ?? 0, ...intervals].map(finiteOr)];
}
