/**
 * POISSON.REG's rules: Poisson regression with the log link, as statsmodels' `sm.GLM(y, X,
 * family=sm.families.Poisson()).fit()`: iteratively reweighted least squares from statsmodels' starting
 * mean (y + ȳ)/2, each step weighting by the mean μ and regressing the working response η + (y − μ)/μ,
 * stopped as LOGIT stops Newton. Data where a coefficient runs off to infinity (every count 0 where an x
 * marks them) does not settle, or settles with a coefficient not identified: #NUM!, as LOGIT answers
 * separation.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { deviance, poissonLogTerm } from "./binomialTerm";
import { etasAt, identified, settled, type LogitData, type LogitFit } from "./logit-math";
import { inverse, type Matrix } from "./matrix-math";
import { dot } from "./projection";
import { sampleMean } from "./sampleMean";
import { timesPowerOfTwo } from "./scaledNumber";
import { nearOneExponent, scaledBy } from "./pairScale";

type Read<T> = T | SpreadsheetError;

const SETTLING_ITERATIONS = 100;
// Where μ is far above y the working response is about η − 1, so IRLS lowers an η that starts too
// high by about 1 a step; a fit without a constant can start too high by up to ln of the largest number.
const MAX_ITERATIONS = SETTLING_ITERATIONS + Math.ceil(Math.log(Number.MAX_VALUE));
// statsmodels' Poisson family starts IRLS from the mean of each count and the counts' mean.
const START_SHARE = 0.5;

/** Counts statsmodels can fit: numbers at least 0, not all 0 (where the constant would run to −∞). */
export const isCountOutcome = (ys: readonly number[]): boolean => ys.every((y) => y >= 0 && Number.isFinite(y)) && ys.some((y) => y > 0);

/** XᵀWv over the design's columns. */
const weightedMoments = (design: readonly number[][], weights: readonly number[], values: readonly number[]): number[] =>
  design.map((column) => column.reduce((sum, x, row) => sum + x * (weights[row] ?? 0) * (values[row] ?? 0), 0));

/** The information matrix XᵀWX, W the weights (the means, for Poisson). */
export const information = (design: readonly number[][], weights: readonly number[]): Matrix => design.map((left) => weightedMoments(design, weights, left));

/** e^(η/2), each mean's square root: a normal double for any mean the doubles hold. */
const rootMeans = (etas: readonly number[]): number[] => etas.map((eta) => Math.exp(eta / 2));

/** The design's columns times √μ, each divided by its own power of two near its largest entry, and those exponents:
 *  products formed from them neither overflow nor round in the subnormals, however far apart the columns are. */
function equilibratedColumns(design: readonly number[][], roots: readonly number[]): { columns: number[][]; exponents: number[] } {
  const rooted = design.map((column) => column.map((x, row) => x * (roots[row] ?? 0)));
  const exponents = rooted.map(nearOneExponent);
  return { columns: rooted.map((column, j) => scaledBy(column, exponents[j] ?? 0)), exponents };
}

const gram = (columns: readonly number[][]): Matrix => columns.map((left) => columns.map((right) => dot(left, right)));

/** √μ times the working response η + (y − μ)/μ: √μ·(η − 1) + y/√μ, without forming μ. */
const rootWorking = (y: number, eta: number, root: number): number => root * (eta - 1) + (y === 0 ? 0 : Math.exp(Math.log(y) - eta / 2));

/** One IRLS step from the linear predictor η = ln μ: the coefficients of the weighted regression of the working
 *  response η + (y − μ)/μ, solved over the equilibrated columns and divided back by their powers of two. */
function irlsStep({ ys, design }: LogitData, etas: readonly number[]): Read<number[]> {
  const roots = rootMeans(etas);
  const { columns, exponents } = equilibratedColumns(design, roots);
  const covariance = inverse(gram(columns));
  if (isSpreadsheetErrorValue(covariance)) return NUM_ERROR;
  const working = etas.map((eta, row) => rootWorking(ys[row] ?? 0, eta, roots[row] ?? 0));
  const moments = columns.map((column) => dot(column, working));
  const beta = covariance.map((row, j) => timesPowerOfTwo(dot(row, moments), -(exponents[j] ?? 0)));
  return beta.every(Number.isFinite) ? beta : NUM_ERROR;
}

/** The coefficients of the weighted least-squares regression of the working response on the
 *  design, or #NUM! when XᵀWX is singular or a coefficient is not finite. */
export function weightedRegression(design: readonly number[][], weights: readonly number[], working: readonly number[]): Read<number[]> {
  const covariance = inverse(information(design, weights));
  if (isSpreadsheetErrorValue(covariance)) return NUM_ERROR;
  const moments = weightedMoments(design, weights, working);
  const beta = covariance.map((row) => dot(row, moments));
  return beta.every(Number.isFinite) ? beta : NUM_ERROR;
}

const meansAt = (design: readonly number[][], beta: readonly number[]): number[] => etasAt(design, beta).map(Math.exp);

/** IRLS until a step settles, at most `remaining` more; #NUM! when it does not or fails on the way. */
function irlsFrom(data: LogitData, etas: number[], beta: number[] | null, remaining: number): Read<number[]> {
  if (remaining === 0) return NUM_ERROR;
  const next = irlsStep(data, etas);
  if (isSpreadsheetErrorValue(next)) return next;
  if (
    beta &&
    settled(
      next.map((value, j) => value - (beta[j] ?? 0)),
      next,
    )
  )
    return next;
  return irlsFrom(data, etasAt(data.design, next), next, remaining - 1);
}

/** Σ y ln μ − μ − ln Γ(y + 1). */
const logLikelihood = (ys: readonly number[], means: readonly number[]): number => ys.reduce((sum, y, row) => sum + poissonLogTerm(y, means[row] ?? 1), 0);

/** The inverse information over the equilibrated columns, whether every coefficient is identified, and each column's
 *  exponent: (XᵀWX)⁻¹'s entry jk is that inverse's divided by 2^(c_j + c_k), kept so a variance past the doubles
 *  still answers its square root. */
function fisherCovariance(design: readonly number[][], beta: readonly number[]): Read<Pick<LogitFit, "covariance" | "covarianceExponents">> {
  const { columns, exponents } = equilibratedColumns(design, rootMeans(etasAt(design, beta)));
  const fisher = gram(columns);
  const covariance = inverse(fisher);
  if (isSpreadsheetErrorValue(covariance) || !identified(fisher, covariance)) return NUM_ERROR;
  return { covariance, covarianceExponents: exponents.map((exponent) => -exponent) };
}

/** The maximum-likelihood fit, with the inverse information matrix and the log-likelihood. */
export function fitPoisson(data: LogitData): Read<LogitFit> {
  const mean = sampleMean(data.ys);
  const coefficients = irlsFrom(
    data,
    data.ys.map((y) => Math.log(START_SHARE * y + START_SHARE * mean)),
    null,
    MAX_ITERATIONS,
  );
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const covariance = fisherCovariance(data.design, coefficients);
  if (isSpreadsheetErrorValue(covariance)) return covariance;
  return { coefficients, ...covariance, logLikelihood: logLikelihood(data.ys, meansAt(data.design, coefficients)) };
}

/** y ln(y/μ) − (y − μ), half a unit deviance (μ at y = 0), by bd0 so a close fit does not cancel. */
const deviancePart = (y: number, mean: number): number => (y === 0 ? mean : deviance(y, mean));

/** (y − μ)² / μ, divided before it is squared so counts near the largest number do not overflow. */
const pearsonPart = (y: number, mean: number): number => (y - mean) * ((y - mean) / mean);

/** The summary rows under the coefficient table, as statsmodels' GLM summary heads them. */
export function poissonRows(data: LogitData, fit: LogitFit): CellValue[][] {
  const { ys, design } = data;
  const means = meansAt(design, fit.coefficients);
  const nullLikelihood = logLikelihood(
    ys,
    ys.map(() => sampleMean(ys)),
  );
  const totalDeviance = 2 * ys.reduce((sum, y, row) => sum + deviancePart(y, means[row] ?? 1), 0);
  const pearson = ys.reduce((sum, y, row) => sum + pearsonPart(y, means[row] ?? 1), 0);
  return [
    ["Log-Likelihood", fit.logLikelihood],
    ["Deviance", totalDeviance],
    ["Pearson chi2", pearson],
    ["Pseudo R-squ. (CS)", -Math.expm1((2 * (nullLikelihood - fit.logLikelihood)) / ys.length)],
    ["No. Observations", ys.length],
    ["Df Residuals", ys.length - fit.coefficients.length],
    // statsmodels' GLM takes one degree for a constant whether or not the design has one.
    ["Df Model", fit.coefficients.length - 1],
  ];
}
