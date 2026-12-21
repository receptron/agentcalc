/**
 * scikit-learn's BayesianRidge at its defaults: the ridge fit whose penalty λ/α is set by MacKay's evidence
 * updates, from α = 1/(var y + ε) and λ = 1, until an update moves the coefficients by less than TOLERANCE in
 * total or MAX_ITERATIONS have run, then the ridge fit at the last α and λ. Worked on the centred data through
 * its thin SVD X = U·S·Vᵀ, in scikit-learn's two algebraic branches for a tall and a wide x. Pure.
 */

import { NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { RegressionData } from "./linest-math";
import { dot, transpose } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { atDataScale, type Centred, type PenaltyFit } from "./penalized-regression-math";
import { compensatedSum } from "./multivariate-sample-math";
import type { SweepWork } from "./jacobiSweeps";

/** The work a fit has done: its SVD's sweeps and its α/λ updates, counted for a caller that bounds them; `mayUpdate`,
 *  when given, is asked before each update, and a refusal makes the fit #NUM!, as `mayRun` does for a sweep. */
export interface FitWork extends SweepWork {
  updates: number;
  mayUpdate?: () => boolean;
}
import { tallKeptSvd } from "./svd-math";

export const BAYESIAN_RIDGE_MAX_ITERATIONS = 300;
const TOLERANCE = 1e-3;
// The Gamma priors on α and λ, scikit-learn's alpha_1 = alpha_2 = lambda_1 = lambda_2.
const PRIOR = 1e-6;

/** The centred data's nonzero singular values s and their vectors: for a tall x (more rows than columns) the right
 *  vectors V and Vᵀ·xᵀy, else the left vectors U and Uᵀy, as scikit-learn's two branches use them. */
interface Spectrum {
  values: number[];
  basis: Matrix;
  projected: number[];
  tall: boolean;
  rows: Matrix;
  columns: Matrix;
  ys: number[];
}

interface Evidence {
  alpha: number;
  lambda: number;
}

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

/** basis·weights, one entry per row of the basis, a basis with no column giving zeros. */
const combined = (basis: Matrix, weights: readonly number[], length: number): number[] =>
  Array.from({ length }, (_, index) => dot(basis[index] ?? [], weights));

/** The posterior mean at the penalty ratio λ/α: V·diag(1/(s² + ratio))·Vᵀxᵀy for a tall x, xᵀ·U·diag(1/(s² + ratio))·Uᵀy else. */
function coefficientsAt({ values, basis, projected, tall, columns, ys }: Spectrum, ratio: number): number[] {
  const weights = values.map((value, index) => (projected[index] ?? 0) / (value * value + ratio));
  if (tall) return combined(basis, weights, columns.length);
  const perRow = combined(basis, weights, ys.length);
  return columns.map((column) => dot(column, perRow));
}

/** MacKay's update from the fit at the current α and λ: γ, the effective number of coefficients, then λ and α. */
function updated(spectrum: Spectrum, coefficients: readonly number[], { alpha, lambda }: Evidence): Evidence {
  const gamma = sumOf(spectrum.values.map((value) => (alpha * value * value) / (lambda + alpha * value * value)));
  const squaredError = sumOf(spectrum.ys.map((y, row) => (y - dot(spectrum.rows[row] ?? [], coefficients)) ** 2));
  return {
    lambda: (gamma + 2 * PRIOR) / (sumOf(coefficients.map((weight) => weight * weight)) + 2 * PRIOR),
    alpha: (spectrum.ys.length - gamma + 2 * PRIOR) / (squaredError + 2 * PRIOR),
  };
}

const totalChange = (before: readonly number[], after: readonly number[]): number =>
  sumOf(after.map((weight, index) => Math.abs((before[index] ?? 0) - weight)));

/** The α and λ the updates settle on: an update whose coefficients moved by less than TOLERANCE is the last. */
function settled(
  spectrum: Spectrum,
  evidence: Evidence,
  previous: readonly number[] | undefined,
  iteration: number,
  work: FitWork,
): Evidence | SpreadsheetError {
  if (work.mayUpdate?.() === false) return NUM_ERROR;
  work.updates += 1;
  const coefficients = coefficientsAt(spectrum, evidence.lambda / evidence.alpha);
  const next = updated(spectrum, coefficients, evidence);
  const done = (previous !== undefined && totalChange(previous, coefficients) < TOLERANCE) || iteration + 1 >= BAYESIAN_RIDGE_MAX_ITERATIONS;
  return done ? next : settled(spectrum, next, coefficients, iteration + 1, work);
}

/** The spectrum of the centred x. Only the nonzero singular values are kept: a zero one adds nothing to the
 *  coefficients or to γ, and leaving it out spares completing its vector. */
function spectrumOf(columns: Matrix, ys: number[], sweepWork: SweepWork): Spectrum | SpreadsheetError {
  const rows = transpose(columns);
  const tall = ys.length > columns.length;
  // The decomposition of xᵀ when x is wide: its right vectors are x's left ones.
  // Each pair is judged on its own lengths: columns of very different sizes are each kept to their own precision.
  const svd = tallKeptSvd(tall ? rows : columns, 0, sweepWork, "pair");
  if (isSpreadsheetErrorValue(svd)) return svd;
  const target = tall ? columns.map((column) => dot(column, ys)) : ys;
  const projected = transpose(svd.v).map((vector) => dot(vector, target));
  return { values: svd.values, basis: svd.v, projected, tall, rows, columns, ys };
}

/** A mean summed with compensation, as numpy's pairwise sum keeps a spread far below a large offset. */
const meanOf = (values: readonly number[]): number => compensatedSum(values) / values.length;

/** x and y less their means. */
function centredOnMeans({ ys, columns }: Pick<RegressionData, "ys" | "columns">): Centred {
  const xMeans = columns.map((column) => meanOf(column));
  const yMean = meanOf(ys);
  return {
    columns: columns.map((column, index) => column.map((value) => value - (xMeans[index] ?? 0))),
    ys: ys.map((y) => y - yMean),
    xMeans,
    yMean,
    scales: columns.map(() => 1),
  };
}

/** BayesianRidge's intercept and coefficients for the columns of `data`; #NUM! when the SVD fails. Its work is
 *  counted into `work`. */
export function bayesianRidge(data: Pick<RegressionData, "ys" | "columns">, work: FitWork = { sweeps: 0, updates: 0 }): PenaltyFit | SpreadsheetError {
  const centredData = centredOnMeans(data);
  const spectrum = spectrumOf(centredData.columns, centredData.ys, work);
  if (isSpreadsheetErrorValue(spectrum)) return spectrum;
  const variance = sumOf(centredData.ys.map((y) => y * y)) / centredData.ys.length;
  const evidence = settled(spectrum, { alpha: 1 / (variance + Number.EPSILON), lambda: 1 }, undefined, 0, work);
  if (isSpreadsheetErrorValue(evidence)) return evidence;
  return atDataScale(coefficientsAt(spectrum, evidence.lambda / evidence.alpha), centredData);
}
