/**
 * LDA and QDA as scikit-learn 1.10.0 fits them: LinearDiscriminantAnalysis(solver="svd") (class means, a pooled
 * within-class scatter whitened by one SVD, the between-class directions by a second) and
 * QuadraticDiscriminantAnalysis (each class's own covariance from the SVD of its centred rows). Priors are the
 * class proportions. Each answers a log-score per class at a point; class-scores-math.ts turns those into
 * probabilities and a label. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { Matrix } from "./matrix-math";
import { singularValueDecomposition } from "./svd-math";

/** Training rows and each row's class index, 0 … classes − 1, every class present. */
export interface CodedRows {
  rows: Matrix;
  codes: number[];
  classes: number;
}

// scikit-learn's tol for both models: a singular value (LDA) or variance (QDA) at or below it counts as zero.
const RANK_TOLERANCE = 1e-4;

const dot = (a: readonly number[], b: readonly number[]): number => a.reduce((total, value, at) => total + value * (b[at] ?? 0), 0);
const column = (matrix: Matrix, at: number): number[] => matrix.map((row) => row[at] ?? 0);

/** Each class's row count, mean row and prior (its share of the rows). */
export function classMoments({ rows, codes, classes }: CodedRows): { counts: number[]; means: Matrix; priors: number[] } {
  const width = rows[0]?.length ?? 0;
  const counts = Array.from({ length: classes }, (_, k) => codes.filter((code) => code === k).length);
  const sums = Array.from({ length: classes }, () => Array.from({ length: width }, () => 0));
  rows.forEach((row, at) => row.forEach((value, j) => ((sums[codes[at] ?? 0] ?? [])[j] = (sums[codes[at] ?? 0]?.[j] ?? 0) + value)));
  const means = sums.map((sum, k) => sum.map((value) => value / (counts[k] ?? 1)));
  return { counts, means, priors: counts.map((count) => count / rows.length) };
}

/** The fitted LDA: the decision's weights and intercepts, and the projection the transform uses. */
export interface LdaFit {
  coef: Matrix;
  intercept: number[];
  xbar: number[];
  scalings: Matrix;
  components: number;
}

/** A column's population standard deviation, 1 where it is 0 (scikit-learn's std[std == 0] = 1). */
const scaleOf = (values: number[]): number => {
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const spread = Math.sqrt(values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length);
  return spread === 0 ? 1 : spread;
};

/** The whitening: columns of V over the kept singular values, divided by each column's scale. */
function whitening(within: Matrix, scales: number[]): Matrix | SpreadsheetError {
  const svd = singularValueDecomposition(within);
  if (!("values" in svd)) return svd;
  const rank = svd.values.filter((value) => value > RANK_TOLERANCE).length;
  return scales.map((scale, j) => Array.from({ length: rank }, (_, r) => (svd.v[j]?.[r] ?? 0) / scale / (svd.values[r] ?? 1)));
}

const times = (left: Matrix, right: Matrix): Matrix => left.map((row) => (right[0] ?? []).map((_, c) => dot(row, column(right, c))));

/** The between-class directions in the whitened space, the second SVD's rank kept relative to its largest value. */
function betweenDirections(moments: ReturnType<typeof classMoments>, xbar: number[], scalings: Matrix, n: number): Matrix | SpreadsheetError {
  const factor = moments.means.length === 1 ? 1 : 1 / (moments.means.length - 1);
  const between = moments.means.map((mean, k) => mean.map((value, j) => Math.sqrt(n * (moments.priors[k] ?? 0) * factor) * (value - (xbar[j] ?? 0))));
  const svd = singularValueDecomposition(times(between, scalings));
  if (!("values" in svd)) return svd;
  const largest = svd.values[0] ?? 0;
  const rank = svd.values.filter((value) => value > RANK_TOLERANCE * largest).length;
  return times(
    scalings,
    svd.v.map((row) => row.slice(0, rank)),
  );
}

/** LDA by scikit-learn's SVD solver. One class is #DIV/0!; no more rows than classes is #NUM!. */
export function fitLda(data: CodedRows): LdaFit | SpreadsheetError {
  const n = data.rows.length;
  if (data.classes < 2) return DIV_ZERO_ERROR;
  if (n <= data.classes) return NUM_ERROR;
  const moments = classMoments(data);
  const centred = data.rows.map((row, at) => row.map((value, j) => value - (moments.means[data.codes[at] ?? 0]?.[j] ?? 0)));
  const width = data.rows[0]?.length ?? 0;
  const scales = Array.from({ length: width }, (_, j) => scaleOf(column(centred, j)));
  const within = centred.map((row) => row.map((value, j) => (Math.sqrt(1 / n) * value) / (scales[j] ?? 1)));
  const whiten = whitening(within, scales);
  if (!Array.isArray(whiten)) return whiten;
  const xbar = Array.from({ length: width }, (_, j) => dot(moments.priors, column(moments.means, j)));
  const scalings = betweenDirections(moments, xbar, whiten, n);
  if (!Array.isArray(scalings)) return scalings;
  return ldaDecision(moments, xbar, scalings, Math.min(data.classes - 1, width, scalings[0]?.length ?? 0));
}

/** The decision function's weights over x and intercepts, from the class means projected by the scalings. */
function ldaDecision(moments: ReturnType<typeof classMoments>, xbar: number[], scalings: Matrix, components: number): LdaFit {
  const projected = times(
    moments.means.map((mean) => mean.map((value, j) => value - (xbar[j] ?? 0))),
    scalings,
  );
  const coef = projected.map((row) => scalings.map((weights) => dot(row, weights)));
  const intercept = projected.map((row, k) => -0.5 * dot(row, row) + Math.log(moments.priors[k] ?? 0) - dot(xbar, coef[k] ?? []));
  return { coef, intercept, xbar, scalings, components };
}

/** Each class's LDA log-score at x. */
export const ldaScores = (fit: LdaFit, x: readonly number[]): number[] => fit.coef.map((weights, k) => dot(weights, x) + (fit.intercept[k] ?? 0));

/** x projected on the discriminant directions, as scikit-learn's transform answers it (each direction's sign may differ). */
export const ldaTransform = (fit: LdaFit, x: readonly number[]): number[] => {
  const centred = x.map((value, j) => value - (fit.xbar[j] ?? 0));
  return Array.from({ length: fit.components }, (_, c) => dot(centred, column(fit.scalings, c)));
};

/** One class's QDA model: its mean, the rotation and variances of its covariance, and its log prior. */
interface QdaClass {
  mean: number[];
  rotation: Matrix;
  variances: number[];
  logPrior: number;
}

/** A class's covariance by the SVD of its centred rows over √n_k (scikit-learn 1.10.0 divides by n_k); a variance at or below the tolerance is #NUM!. */
function qdaClass(rows: Matrix, mean: number[], prior: number): QdaClass | SpreadsheetError {
  if (rows.length < 2) return NUM_ERROR;
  const scaled = rows.map((row) => row.map((value, j) => (value - (mean[j] ?? 0)) / Math.sqrt(rows.length)));
  const svd = singularValueDecomposition(scaled);
  if (!("values" in svd)) return svd;
  const variances = svd.values.map((value) => value * value);
  if (variances.length < mean.length || variances.some((variance) => !(variance > RANK_TOLERANCE))) return NUM_ERROR;
  return { mean, rotation: svd.v, variances, logPrior: Math.log(prior) };
}

/** QDA: each class's Gaussian. One class is #DIV/0!; a class whose covariance is not of full rank is #NUM! (scikit-learn raises). */
export function fitQda(data: CodedRows): QdaClass[] | SpreadsheetError {
  if (data.classes < 2) return DIV_ZERO_ERROR;
  const moments = classMoments(data);
  const fitted = moments.means.map((mean, k) =>
    qdaClass(
      data.rows.filter((_, at) => data.codes[at] === k),
      mean,
      moments.priors[k] ?? 0,
    ),
  );
  const failed = fitted.find((each): each is SpreadsheetError => !("mean" in each));
  return failed ?? fitted.filter((each): each is QdaClass => "mean" in each);
}

/** Each class's QDA log-score at x: −½(Σ log variances + the whitened distance²) + log prior. */
export const qdaScores = (fit: QdaClass[], x: readonly number[]): number[] =>
  fit.map(({ mean, rotation, variances, logPrior }) => {
    const centred = x.map((value, j) => value - (mean[j] ?? 0));
    const distance = variances.reduce((total, variance, r) => total + dot(centred, column(rotation, r)) ** 2 / variance, 0);
    return -0.5 * (variances.reduce((total, variance) => total + Math.log(variance), 0) + distance) + logPrior;
  });
