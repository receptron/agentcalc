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
import { scaledBy, scaleExponent } from "./pairScale";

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

/** Whether each row's design is not all 0: a row that is adds nothing to XᵀWX or XᵀWz. */
const reachedRows = (design: readonly number[][], rows: number): boolean[] =>
  Array.from({ length: rows }, (_, row) => design.some((column) => (column[row] ?? 0) !== 0));

/** The largest η among the rows the design reaches. */
const largestReached = (etas: readonly number[], reached: readonly boolean[]): number =>
  etas.reduce((top, eta, row) => (reached[row] ? Math.max(top, eta) : top), -Infinity);

/** The means e^η divided by the largest the design reaches, so counts near the largest number neither overflow nor
 *  lose the smaller means, and a row of zeros beside them cannot leave them subnormal; such a row weighs 0. The IRLS
 *  step and the identification check do not depend on that common factor. */
function relativeMeans(etas: readonly number[], design: readonly number[][]): number[] {
  const reached = reachedRows(design, etas.length);
  const largest = largestReached(etas, reached);
  return etas.map((eta, row) => (reached[row] ? Math.exp(eta - largest) : 0));
}

/** y / μ from ln μ, without forming μ. */
const countOverMean = (y: number, eta: number): number => (y === 0 ? 0 : Math.exp(Math.log(y) - eta));

/** One IRLS step from the linear predictor η = ln μ: the coefficients of the weighted regression of
 *  the working response η + (y − μ)/μ. */
function irlsStep({ ys, design }: LogitData, etas: readonly number[]): Read<number[]> {
  const working = etas.map((eta, row) => eta + countOverMean(ys[row] ?? 0, eta) - 1);
  return weightedRegression(design, relativeMeans(etas, design), working);
}

/** An information matrix divided by a power of two when its largest entry is far from 1, and that exponent. */
function nearOneSystem(information: Matrix): { system: Matrix; exponent: number } {
  const exponent = scaleExponent(information.flat());
  return { system: information.map((row) => scaledBy(row, exponent)), exponent };
}

/** The coefficients of the weighted least-squares regression of the working response on the
 *  design, or #NUM! when XᵀWX is singular or a coefficient is not finite. */
export function weightedRegression(design: readonly number[][], weights: readonly number[], working: readonly number[]): Read<number[]> {
  // Both sides divided by one power of two, so an information past the doubles' range still solves.
  const { system, exponent } = nearOneSystem(information(design, weights));
  const covariance = inverse(system);
  if (isSpreadsheetErrorValue(covariance)) return NUM_ERROR;
  const moments = scaledBy(weightedMoments(design, weights, working), exponent);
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

/** The inverse information matrix and whether every coefficient is identified, from the relative
 *  means: (XᵀWX)⁻¹ is the relative one's inverse divided by the largest mean. */
function fisherCovariance(design: readonly number[][], beta: readonly number[]): Read<Pick<LogitFit, "covariance" | "covarianceExponent">> {
  const etas = etasAt(design, beta);
  const { system: fisher, exponent } = nearOneSystem(information(design, relativeMeans(etas, design)));
  const relative = inverse(fisher);
  if (isSpreadsheetErrorValue(relative) || !identified(fisher, relative)) return NUM_ERROR;
  const largest = largestReached(etas, reachedRows(design, etas.length));
  const covariance = relative.map((row) => scaledBy(row, exponent).map((value) => value * Math.exp(-largest)));
  return covariance.flat().every(Number.isFinite) ? { covariance } : covarianceBeyondDoubles(relative, exponent, largest);
}

/** The covariance relative·2^−exponent·e^(−largest) past the doubles, kept as relative·m² over 2^(2k) for
 *  2^(−exponent/2)·e^(−largest/2) = m·2^k: its square root, the error, is restored from a power of two alone. */
function covarianceBeyondDoubles(relative: Matrix, exponent: number, largest: number): Pick<LogitFit, "covariance" | "covarianceExponent"> {
  const half = Math.exp(-largest / 2);
  const power = Math.floor(Math.log2(half));
  const mantissa = timesPowerOfTwo(half, -power);
  return { covariance: relative.map((row) => row.map((value) => value * mantissa * mantissa)), covarianceExponent: power - exponent / 2 };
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
