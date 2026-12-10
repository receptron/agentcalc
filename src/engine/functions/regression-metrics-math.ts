/**
 * The regression metrics as scikit-learn's `sklearn.metrics` computes them: mean absolute error,
 * root mean squared error, mean absolute percentage error (a fraction) and r2_score, which differs
 * from RSQ by scoring the predictions given rather than the best line through them. Pure.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { mean, sumOfSquaredDeviations } from "./analysis-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";

export const REGRESSION_METRICS = ["r2", "mae", "rmse", "mape"] as const;
export type RegressionMetric = (typeof REGRESSION_METRICS)[number];
export const DEFAULT_REGRESSION_METRIC: RegressionMetric = "r2";

const errorsOf = (actual: readonly number[], predicted: readonly number[]): number[] => actual.map((value, index) => value - (predicted[index] ?? 0));

const sumOfSquares = (values: readonly number[]): number => values.reduce((sum, value) => sum + value * value, 0);

/** 1 − (residual sum of squares) / (total sum of squares); #DIV/0! for a constant actual. */
function r2Score(actual: number[], predicted: readonly number[]): number | SpreadsheetError {
  const total = sumOfSquaredDeviations(actual);
  return total === 0 ? DIV_ZERO_ERROR : 1 - sumOfSquares(errorsOf(actual, predicted)) / total;
}

/** The mean of |error| / |actual|; #DIV/0! for an actual of 0, where scikit-learn divides by machine epsilon instead of any smaller actual. */
function meanAbsolutePercentageError(actual: readonly number[], predicted: readonly number[]): number | SpreadsheetError {
  if (actual.includes(0)) return DIV_ZERO_ERROR;
  return mean(errorsOf(actual, predicted).map((error, index) => Math.abs(error) / Math.abs(actual[index] ?? 1)));
}

type Score = (actual: number[], predicted: readonly number[]) => number | SpreadsheetError;

/** `score` over both lists divided by one power of two near their largest magnitude, the answer
 *  multiplied back `degree` times, so no square on the way overflows or underflows. */
const scaledScore =
  (score: Score, degree: number): Score =>
  (actual, predicted) => {
    const exponent = scaleExponent([...actual, ...predicted]);
    const result = score(scaledBy(actual, exponent), scaledBy(predicted, exponent));
    return isSpreadsheetErrorValue(result) ? result : timesPowerOfTwo(result, degree * exponent);
  };

const SCORES: Readonly<Record<RegressionMetric, Score>> = {
  r2: scaledScore(r2Score, 0),
  mae: scaledScore((actual, predicted) => mean(errorsOf(actual, predicted).map(Math.abs)), 1),
  rmse: scaledScore((actual, predicted) => Math.sqrt(mean(errorsOf(actual, predicted).map((error) => error * error))), 1),
  mape: meanAbsolutePercentageError,
};

/** REGRESSION.SCORE: the metric over paired numbers. */
export const regressionScore = (actual: number[], predicted: readonly number[], metric: RegressionMetric): number | SpreadsheetError =>
  SCORES[metric](actual, predicted);
