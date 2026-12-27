/**
 * LOGIT's rules: logistic regression of a 0/1 outcome, fitted by Newton's method on the
 * log-likelihood (iteratively reweighted least squares) as statsmodels' `sm.Logit(y, X).fit()`
 * fits it, and its summary: each coefficient with its standard error, z, p and 95% interval, then
 * the pseudo r², the log-likelihood, the null log-likelihood, the likelihood-ratio test's p, the
 * observations and degrees of freedom. Separated data, perfectly or almost, are #NUM! rather than
 * coefficients running off to infinity: Newton does not settle, or settles only once probabilities
 * round to 0 or 1, where the information matrix is singular.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper } from "./distribution-families-math";
import { normalUpperQuantile, normalUpperTail } from "./distribution-math";
import { exactlyRestoredRow } from "./exact-coefficient-row-math";
import type { Rational } from "./exactRational";
import { inverse, type Matrix } from "./matrix-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";
import { rowInColumnUnits } from "./tested-coefficients-math";

type Read<T> = T | SpreadsheetError;

const HEADER = ["coef", "std err", "z", "P>|z|", "[0.025", "0.975]"];
// The interval statsmodels' conf_int() gives by default: 95%, so 2.5% in each tail.
const TAIL_SHARE = 0.025;
const MAX_ITERATIONS = 100;
// Newton's step is done when it moves no coefficient by more than this share of its size (or of 1).
const STEP_TOLERANCE = 1e-11;
// A coefficient whose variance, times its own information, passes this (its variance inflation in
// the weighted fit) is not identified: once probabilities round to 0 or 1 under quasi-separation,
// Newton stops moving while the information matrix is singular to within rounding.
export const MAX_INFLATION = 1e10;

/** The data of a fit: the outcomes, 0 or 1, and the design's columns, the constant (1s) first. */
export interface LogitData {
  ys: number[];
  design: number[][];
}

/** A settled fit: the coefficients in the design's order, the inverse of the information matrix,
 *  and the log-likelihood. */
export interface LogitFit {
  coefficients: number[];
  /** The covariance divided by 2^covarianceExponent (an even power; 0 when absent), so a variance past the doubles
   *  whose square root is not keeps its error. */
  covariance: Matrix;
  covarianceExponent?: number;
  logLikelihood: number;
}

/** ln(1 + e^η), without overflow for a large η. */
export const softplus = (eta: number): number => (eta > 0 ? eta + Math.log1p(Math.exp(-eta)) : Math.log1p(Math.exp(eta)));

/** 1 / (1 + e^−η), without overflow either way. */
export const logistic = (eta: number): number => (eta >= 0 ? 1 / (1 + Math.exp(-eta)) : Math.exp(eta) / (1 + Math.exp(eta)));

export const linear = (design: readonly number[][], beta: readonly number[], row: number): number =>
  design.reduce((sum, column, j) => sum + (column[row] ?? 0) * (beta[j] ?? 0), 0);

/** The linear predictor η at every row of the column-major design. */
export const etasAt = (design: readonly number[][], beta: readonly number[]): number[] => (design[0] ?? []).map((_, row) => linear(design, beta, row));

/** Σ y·η − ln(1 + e^η) over the observations. */
const logLikelihoodAt = ({ ys, design }: LogitData, beta: readonly number[]): number =>
  ys.reduce((sum, y, row) => {
    const eta = linear(design, beta, row);
    return sum + y * eta - softplus(eta);
  }, 0);

/** The gradient Xᵀ(y − p) and the information matrix XᵀWX, W = p(1 − p), at beta. */
function derivatives({ ys, design }: LogitData, beta: readonly number[]): { gradient: number[]; information: Matrix } {
  const fitted = ys.map((_, row) => logistic(linear(design, beta, row)));
  const weights = fitted.map((p) => p * (1 - p));
  const gradient = design.map((column) => column.reduce((sum, x, row) => sum + x * ((ys[row] ?? 0) - (fitted[row] ?? 0)), 0));
  const information = design.map((left) => design.map((right) => left.reduce((sum, x, row) => sum + x * (right[row] ?? 0) * (weights[row] ?? 0), 0)));
  return { gradient, information };
}

export const settled = (step: readonly number[], beta: readonly number[]): boolean =>
  step.every((change, j) => Math.abs(change) <= STEP_TOLERANCE * Math.max(1, Math.abs(beta[j] ?? 0)));

export const identified = (information: Matrix, covariance: Matrix): boolean =>
  covariance.every((row, j) => {
    const inflation = (row[j] ?? Number.NaN) * (information[j]?.[j] ?? Number.NaN);
    return inflation > 0 && inflation < MAX_INFLATION;
  });

interface Newton {
  beta: number[];
  done: boolean;
}

/** One Newton step from beta, or #NUM! when the information matrix is singular. */
function newtonStep(data: LogitData, state: Newton): Read<Newton> {
  const { gradient, information } = derivatives(data, state.beta);
  const covariance = inverse(information);
  if (isSpreadsheetErrorValue(covariance)) return NUM_ERROR;
  const step = covariance.map((row) => row.reduce((sum, value, j) => sum + value * (gradient[j] ?? 0), 0));
  const beta = state.beta.map((value, j) => value + (step[j] ?? 0));
  if (!beta.every(Number.isFinite)) return NUM_ERROR;
  return { beta, done: settled(step, beta) };
}

/** Newton's steps from `state` until one settles, at most `remaining` more. */
function newtonFrom(data: LogitData, state: Newton, remaining: number): Read<Newton> {
  if (state.done || remaining === 0) return state;
  const next = newtonStep(data, state);
  return isSpreadsheetErrorValue(next) ? next : newtonFrom(data, next, remaining - 1);
}

/** The maximum-likelihood fit from coefficients of 0; #NUM! when it does not settle within
 *  MAX_ITERATIONS steps (quasi-separation, where a coefficient keeps growing) or fails on the way. */
export function fitLogit(data: LogitData): Read<LogitFit> {
  const final = newtonFrom(data, { beta: data.design.map(() => 0), done: false }, MAX_ITERATIONS);
  if (isSpreadsheetErrorValue(final) || !final.done) return NUM_ERROR;
  const { information } = derivatives(data, final.beta);
  const covariance = inverse(information);
  if (isSpreadsheetErrorValue(covariance) || !identified(information, covariance)) return NUM_ERROR;
  return { coefficients: final.beta, covariance, logLikelihood: logLikelihoodAt(data, final.beta) };
}

/** The design over x columns, a column of 1s first when there is a constant; a column is divided by the power of
 *  two `exponentOf` gives it (an exact step): by default only one near the largest or smallest number, which keeps
 *  XᵀWX finite. */
export function logitDesign(
  ys: number[],
  columns: readonly number[][],
  withConstant: boolean,
  exponentOf: (column: readonly number[]) => number = scaleExponent,
): { data: LogitData; exponents: number[] } {
  const exponents = columns.map(exponentOf);
  const scaled = columns.map((column, index) => scaledBy(column, exponents[index] ?? 0));
  const ones = withConstant ? [ys.map(() => 1)] : [];
  return { data: { ys, design: [...ones, ...scaled] }, exponents: [...ones.map(() => 0), ...exponents] };
}

/** The constant-only log-likelihood statsmodels reports as LL-Null: n·(ȳ ln ȳ + (1 − ȳ) ln(1 − ȳ)). */
export function nullLogLikelihood(ys: readonly number[]): number {
  const n = ys.length;
  const share = ys.reduce((sum, y) => sum + y, 0) / n;
  return n * (share * Math.log(share) + (1 - share) * Math.log1p(-share));
}

/** One coefficient's row: name, coefficient, standard error, z, two-sided p and the interval. */
const reachOf = (error: number): number => normalUpperQuantile(TAIL_SHARE) * error;

function coefficientRow(name: CellValue, coefficient: number, error: number): CellValue[] {
  const z = coefficient / error;
  const reach = reachOf(error);
  return [name, coefficient, error, z, 2 * normalUpperTail(Math.abs(z)), coefficient - reach, coefficient + reach];
}

/** What a summary's coefficient rows come from: a fit over the design logitDesign made, with the
 *  exponent each column was divided by, and the names of the x variables. */
export interface CoefficientSource {
  fit: Pick<LogitFit, "coefficients" | "covariance" | "covarianceExponent">;
  exponents: number[];
  withConstant: boolean;
  names: CellValue[];
  /** A coefficient known exactly, by its column, answered from that value rather than from the fit's rounded one. */
  exactCoefficients?: readonly (Rational | undefined)[];
}

/** What LOGIT summarises: the fit at the data's scale, the outcomes, and the names. */
export interface LogitSummary extends CoefficientSource {
  fit: LogitFit;
  ys: number[];
  yName: CellValue;
}

/** The coefficient rows, the constant first, each found in the fit's scale and answered in the scale of its x. */
function coefficientRows({ fit, exponents, withConstant, names, exactCoefficients }: CoefficientSource): CellValue[][] {
  const labels = [...(withConstant ? ["const"] : []), ...names];
  return labels.map((label, j) => {
    // The covariance's own power of two is restored after the root, so an error whose variance passes the doubles is kept.
    const error = timesPowerOfTwo(Math.sqrt(fit.covariance[j]?.[j] ?? 0), (fit.covarianceExponent ?? 0) / 2);
    const row = coefficientRow(label, fit.coefficients[j] ?? 0, error);
    const exact = exactCoefficients?.[j];
    return exact === undefined ? rowInColumnUnits(row, exponents[j] ?? 0) : exactlyRestoredRow(row, exact, reachOf(error), exponents[j] ?? 0);
  });
}

/** The label and value rows under the coefficient table, as statsmodels' summary heads them. */
function summaryRows({ fit, ys }: LogitSummary): CellValue[][] {
  const nullLikelihood = nullLogLikelihood(ys);
  // statsmodels' discrete models take one degree for a constant whether or not the design has one.
  const modelDegrees = fit.coefficients.length - 1;
  const ratio = 2 * (fit.logLikelihood - nullLikelihood);
  return [
    ["Pseudo R-squ.", 1 - fit.logLikelihood / nullLikelihood],
    ["Log-Likelihood", fit.logLikelihood],
    ["LL-Null", nullLikelihood],
    ["LLR p-value", modelDegrees > 0 ? chiSquareUpper(ratio, modelDegrees) : NUM_ERROR],
    ["No. Observations", ys.length],
    ["Df Residuals", ys.length - fit.coefficients.length],
    ["Df Model", modelDegrees],
  ];
}

/** The coefficient table under a header row, then labelled rows padded to its width. */
export function zSummary(source: CoefficientSource, yName: CellValue, rows: CellValue[][]): CellValue[][] {
  const blank = HEADER.slice(1).map(() => "");
  return [[yName, ...HEADER], ...coefficientRows(source), ...rows.map((row) => row.concat(blank))];
}

/** LOGIT: the coefficient table under a header row, then the summary rows. */
export const logitSummary = (summary: LogitSummary): CellValue[][] => zSummary(summary, summary.yName, summaryRows(summary));

const binadeOf = (value: number): number => Math.floor(Math.log2(Math.abs(value)));

/** x · coefficient · 2^−exponent as their mantissas' product times one power of two, so it is the exact product
 *  rounded once wherever that is a normal double, however far past the doubles x · 2^−exponent alone would be. */
export function scaledTerm(x: number, coefficient: number, exponent: number): number {
  if (x === 0 || coefficient === 0) return 0;
  const [ofX, ofCoefficient] = [binadeOf(x), binadeOf(coefficient)];
  const mantissas = timesPowerOfTwo(x, -ofX) * timesPowerOfTwo(coefficient, -ofCoefficient);
  return timesPowerOfTwo(mantissas, ofX + ofCoefficient - exponent);
}

/** Σ x_j·β_j·2^−e_j, x in its own units and β fitted over x / 2^e, each term formed by scaledTerm. */
export const scaledLinear = (values: readonly number[], coefficients: readonly number[], exponents: readonly number[]): number =>
  values.reduce((sum, x, j) => sum + scaledTerm(x, coefficients[j] ?? 0, exponents[j] ?? 0), 0);

/** The fitted probability at one set of x values, in the fit's own scale. */
export function probabilityAt(fit: LogitFit, exponents: readonly number[], withConstant: boolean, xs: readonly number[]): number {
  return logistic(scaledLinear([...(withConstant ? [1] : []), ...xs], fit.coefficients, exponents));
}

/** Outcomes that are each 0 or 1, holding both (one alone is separated by any constant). */
export const isBinaryOutcome = (ys: readonly number[]): boolean => ys.every((y) => y === 0 || y === 1) && ys.includes(0) && ys.includes(1);
