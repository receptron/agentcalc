/**
 * Gaussian naive Bayes as scikit-learn 1.10.0's GaussianNB fits it: each class's per-feature mean and population
 * variance, every variance widened by var_smoothing (1e-9) times the largest feature variance over all rows, and
 * the class proportions as priors. Answers a log-score per class at a point. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { classMoments, type CodedRows } from "./discriminant-math";
import { transpose } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";

// GaussianNB's var_smoothing default.
const VAR_SMOOTHING = 1e-9;

export interface NaiveBayesFit {
  means: Matrix;
  variances: Matrix;
  logPriors: number[];
}

const populationVariance = (values: number[]): number => {
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  return values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length;
};

/** The fit; #NUM! when every feature is constant (no variance to smooth by). */
export function fitNaiveBayes(data: CodedRows): NaiveBayesFit | SpreadsheetError {
  const epsilon = VAR_SMOOTHING * Math.max(...transpose(data.rows).map(populationVariance));
  if (!(epsilon > 0)) return NUM_ERROR;
  const moments = classMoments(data);
  const variances = moments.means.map((_, k) =>
    transpose(data.rows.filter((__, at) => data.codes[at] === k)).map((values) => populationVariance(values) + epsilon),
  );
  return { means: moments.means, variances, logPriors: moments.priors.map(Math.log) };
}

/** Each class's joint log-likelihood at x. */
export const naiveBayesScores = (fit: NaiveBayesFit, x: readonly number[]): number[] =>
  fit.means.map((mean, k) =>
    (fit.variances[k] ?? []).reduce(
      (total, variance, j) => total - 0.5 * Math.log(2 * Math.PI * variance) - (0.5 * ((x[j] ?? 0) - (mean[j] ?? 0)) ** 2) / variance,
      fit.logPriors[k] ?? 0,
    ),
  );
