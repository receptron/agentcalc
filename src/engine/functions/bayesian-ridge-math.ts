/**
 * scikit-learn's BayesianRidge at its defaults: the ridge fit whose penalty λ/α is set by MacKay's evidence
 * updates, from α = 1/(var y + ε) and λ = 1, until an update moves the coefficients by less than TOLERANCE in
 * total or MAX_ITERATIONS have run, then the ridge fit at the last α and λ. Worked on the centred data through
 * its thin SVD X = U·S·Vᵀ, the coefficients V·diag(s/(s² + λ/α))·Uᵀy, as scikit-learn works them. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { RegressionData } from "./linest-math";
import { dot, transpose } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { atDataScale, centred, type PenaltyFit } from "./penalized-regression-math";
import { singularValueDecomposition } from "./svd-math";

export const BAYESIAN_RIDGE_MAX_ITERATIONS = 300;
const TOLERANCE = 1e-3;
// The Gamma priors on α and λ, scikit-learn's alpha_1 = alpha_2 = lambda_1 = lambda_2.
const PRIOR = 1e-6;

/** The centred data's singular values, right vectors and Uᵀy, and what each update reads. */
interface Spectrum {
  values: number[];
  v: Matrix;
  uy: number[];
  rows: Matrix;
  ys: number[];
}

interface Evidence {
  alpha: number;
  lambda: number;
}

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

/** The posterior mean at the penalty ratio λ/α: V·diag(s/(s² + ratio))·Uᵀy. */
function coefficientsAt({ values, v, uy }: Spectrum, ratio: number): number[] {
  const weights = values.map((value, index) => (value * (uy[index] ?? 0)) / (value * value + ratio));
  return v.map((row) => dot(row, weights));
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
function settled(spectrum: Spectrum, evidence: Evidence, previous: readonly number[] | undefined, iteration: number): Evidence {
  const coefficients = coefficientsAt(spectrum, evidence.lambda / evidence.alpha);
  const next = updated(spectrum, coefficients, evidence);
  const done = (previous !== undefined && totalChange(previous, coefficients) < TOLERANCE) || iteration + 1 >= BAYESIAN_RIDGE_MAX_ITERATIONS;
  return done ? next : settled(spectrum, next, coefficients, iteration + 1);
}

/** BayesianRidge's intercept and coefficients for the columns of `data`; #NUM! when the SVD fails. */
export function bayesianRidge(data: Pick<RegressionData, "ys" | "columns">): PenaltyFit | SpreadsheetError {
  const centredData = centred({ ...data, byRows: false }, false);
  const rows = transpose(centredData.columns);
  const svd = singularValueDecomposition(rows);
  if (isSpreadsheetErrorValue(svd)) return svd;
  const uy = transpose(svd.u).map((column) => dot(column, centredData.ys));
  const spectrum: Spectrum = { values: svd.values, v: svd.v, uy, rows, ys: centredData.ys };
  const variance = sumOf(centredData.ys.map((y) => y * y)) / centredData.ys.length;
  const evidence = settled(spectrum, { alpha: 1 / (variance + Number.EPSILON), lambda: 1 }, undefined, 0);
  return atDataScale(coefficientsAt(spectrum, evidence.lambda / evidence.alpha), centredData);
}
