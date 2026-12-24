/**
 * GLM's rules, as statsmodels' `sm.GLM(y, X, family=…).fit()`: iteratively reweighted least squares
 * from the family's starting means, each step regressing the working response η + (y − μ)·g′(μ) with
 * weights w / (V(μ)·g′(μ)²), stopped as LOGIT stops Newton. A move that turns back
 * on the one before without shrinking well below it is halved: Fisher scoring alone can swing around
 * the maximum without closing in for a link that is not the family's canonical one. A move that
 * leaves the family's means is halved too, as R's glm.fit halves it. The covariance is the inverse of XᵀWX at
 * the fit times the scale (Pearson χ² over the residual degrees of freedom for Gaussian and Gamma, 1
 * otherwise). A fit that does not settle, leaves the family's means, or has a coefficient that is not
 * identified is #NUM!, as POISSON.REG answers.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { Family } from "./glm-families";
import { stationary } from "./glm-edge-math";
import type { Link } from "./glm-links";
import { etasAt, identified, settled, type LogitFit } from "./logit-math";
import { inverse, type Matrix } from "./matrix-math";
import { information, weightedRegression } from "./poisson-math";
import { dot } from "./projection";

type Read<T> = T | SpreadsheetError;

const MAX_ITERATIONS = 200;
// A move is halved at most this often; each halving brings it closer to where it started.
const MAX_HALVINGS = 60;
// A move that turns back on the one before is halved until it is at most this share of that one.
const SWING_SHARE = 0.5;

/** The data of a fit: the outcomes (a binomial one as a share of its trials), each one's weight
 *  (its trials; 1 for every other family), and the design's columns, the constant first. */
export interface GlmData {
  ys: number[];
  weights: number[];
  design: number[][];
}

/** A family with its link; `mleScale` says the log-likelihood takes the deviance over n as its scale
 *  (statsmodels' Gaussian with the identity link) rather than the fit's own. */
export interface GlmModel {
  family: Family;
  link: Link;
  mleScale: boolean;
}

/** A settled fit: LOGIT's coefficients, covariance and log-likelihood, with the means and the scale. */
export interface GlmFit extends LogitFit {
  means: number[];
  scale: number;
}

/** The IRLS weights w / (V(μ)·g′(μ)²) at the means. */
const irlsWeights = ({ family, link }: GlmModel, weights: readonly number[], means: readonly number[]): number[] =>
  means.map((mean, row) => (weights[row] ?? 1) / (family.variance(mean) * link.slope(mean) ** 2));

/** The means at η, or #NUM! when one leaves the family's range. */
function meansOf({ family, link }: GlmModel, etas: readonly number[]): Read<number[]> {
  const means = etas.map(link.mean);
  return means.every(family.validMean) ? means : NUM_ERROR;
}

/** One IRLS step from the linear predictor η: the weighted regression of the working response. */
function irlsStep(data: GlmData, model: GlmModel, etas: readonly number[]): Read<number[]> {
  const means = meansOf(model, etas);
  if (isSpreadsheetErrorValue(means)) return means;
  const working = etas.map((eta, row) => eta + ((data.ys[row] ?? 0) - (means[row] ?? 0)) * model.link.slope(means[row] ?? 0));
  return weightedRegression(data.design, irlsWeights(model, data.weights, means), working);
}

/** Whether a move turns back on the one before it without shrinking to at most SWING_SHARE of it:
 *  Fisher scoring swinging around the maximum rather than closing in on it. */
function swings(step: readonly number[], previous: readonly number[] | null): boolean {
  if (previous === null || dot([...step], [...previous]) >= 0) return false;
  return dot([...step], [...step]) > SWING_SHARE ** 2 * dot([...previous], [...previous]);
}

/** The move from `from` toward `target`, halved while it swings or leaves the family's means, at most
 *  `halvings` times; null when it still does. */
function dampedMove(
  data: GlmData,
  model: GlmModel,
  from: readonly number[],
  target: number[],
  previous: readonly number[] | null,
  halvings: number,
): number[] | null {
  const step = target.map((value, j) => value - (from[j] ?? 0));
  const valid = !isSpreadsheetErrorValue(meansOf(model, etasAt(data.design, target)));
  if (valid && !swings(step, previous)) return target;
  if (halvings === 0) return null;
  const halfway = target.map((value, j) => (value + (from[j] ?? 0)) / 2);
  return dampedMove(data, model, from, halfway, previous, halvings - 1);
}

/** IRLS from beta until a step settles, at most `remaining` more; #NUM! when it does not settle, or a
 *  move no halving keeps within the family's means and out of a swing. */
function irlsFrom(data: GlmData, model: GlmModel, beta: number[], previous: number[] | null, remaining: number): Read<number[]> {
  if (remaining === 0) return NUM_ERROR;
  const target = irlsStep(data, model, etasAt(data.design, beta));
  if (isSpreadsheetErrorValue(target)) return target;
  if (
    settled(
      target.map((value, j) => value - (beta[j] ?? 0)),
      target,
    )
  )
    return target;
  const next = dampedMove(data, model, beta, target, previous, MAX_HALVINGS);
  if (next === null) return NUM_ERROR;
  return irlsFrom(
    data,
    model,
    next,
    next.map((value, j) => value - (beta[j] ?? 0)),
    remaining - 1,
  );
}

/** The first IRLS step, from the family's starting means, then IRLS from there. */
function irls(data: GlmData, model: GlmModel, starts: readonly number[]): Read<number[]> {
  const first = irlsStep(data, model, starts.map(model.link.link));
  if (isSpreadsheetErrorValue(first)) return first;
  return isSpreadsheetErrorValue(meansOf(model, etasAt(data.design, first))) ? NUM_ERROR : irlsFrom(data, model, first, null, MAX_ITERATIONS);
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The outcomes' mean, each weighted by its trials. */
const weightedAverage = ({ ys, weights }: GlmData): number => sum(ys.map((y, row) => y * (weights[row] ?? 1))) / sum(weights);

/** Pearson's χ²: Σ w (y − μ)² / V(μ). */
const pearsonChiSquare = ({ family }: GlmModel, { ys, weights }: GlmData, means: readonly number[]): number =>
  sum(ys.map((y, row) => ((weights[row] ?? 1) * (y - (means[row] ?? 0)) ** 2) / family.variance(means[row] ?? 1)));

const totalDeviance = ({ family }: GlmModel, { ys, weights }: GlmData, means: readonly number[]): number =>
  sum(ys.map((y, row) => family.deviance(y, means[row] ?? 1, weights[row] ?? 1)));

/** The scale the standard errors take: Pearson's χ² over the residual degrees of freedom, or 1;
 *  none left leaves it undefined (NaN), never χ²/0's Infinity, which would make every z 0. */
function scaleOf(model: GlmModel, data: GlmData, means: readonly number[], df: number): number {
  if (!model.family.estimatesScale) return 1;
  return df > 0 ? pearsonChiSquare(model, data, means) / df : Number.NaN;
}

/** Σ of each observation's log-likelihood at the means, at the scale statsmodels' llf takes. */
function logLikelihood(model: GlmModel, data: GlmData, means: readonly number[], scale: number): number {
  const llfScale = model.mleScale ? totalDeviance(model, data, means) / data.ys.length : scale;
  return sum(data.ys.map((y, row) => model.family.logLikelihood(y, means[row] ?? 1, data.weights[row] ?? 1, llfScale)));
}

/** The covariance scale·(XᵀWX)⁻¹ at the fit, or #NUM! when a coefficient is not identified. */
function covarianceAt(model: GlmModel, data: GlmData, means: readonly number[], scale: number): Read<Matrix> {
  const fisher = information(data.design, irlsWeights(model, data.weights, means));
  const unscaled = inverse(fisher);
  if (isSpreadsheetErrorValue(unscaled) || !identified(fisher, unscaled)) return NUM_ERROR;
  return unscaled.map((row) => row.map((value) => value * scale));
}

/** The means at the coefficients, or #NUM! when one leaves the family's range or the maximum sits on its edge. */
function meansOnRange(model: GlmModel, data: GlmData, coefficients: readonly number[]): Read<number[]> {
  const means = meansOf(model, etasAt(data.design, coefficients));
  const { edgeDistance } = model.family;
  if (isSpreadsheetErrorValue(means) || edgeDistance === undefined) return means;
  const scoreFactor = (mean: number, weight: number): number => weight / (model.family.variance(mean) * model.link.slope(mean));
  return stationary({ ys: data.ys, means, weights: data.weights, columns: data.design, scoreFactor, edgeDistance }) ? means : NUM_ERROR;
}

/** The maximum-likelihood fit, or #NUM!. */
export function fitGlm(data: GlmData, model: GlmModel): Read<GlmFit> {
  const average = weightedAverage(data);
  const starts = data.ys.map((y) => model.family.start(y, average));
  const coefficients = irls(data, model, starts);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const means = meansOnRange(model, data, coefficients);
  if (isSpreadsheetErrorValue(means)) return means;
  const scale = scaleOf(model, data, means, data.ys.length - coefficients.length);
  const covariance = covarianceAt(model, data, means, scale);
  if (isSpreadsheetErrorValue(covariance)) return covariance;
  return { coefficients, covariance, logLikelihood: logLikelihood(model, data, means, scale), means, scale };
}

/** The constant-only model's log-likelihood, statsmodels' llnull: every mean the weighted mean of
 *  the outcomes, at the fitted model's scale. */
function nullLogLikelihood({ family }: GlmModel, data: GlmData, scale: number): number {
  const average = weightedAverage(data);
  return sum(data.ys.map((y, row) => family.logLikelihood(y, average, data.weights[row] ?? 1, scale)));
}

/** The summary rows under the coefficient table: POISSON.REG's, then the scale. */
export function glmRows(model: GlmModel, data: GlmData, fit: GlmFit): CellValue[][] {
  const n = data.ys.length;
  const coefficients = fit.coefficients.length;
  return [
    ["Log-Likelihood", fit.logLikelihood],
    ["Deviance", totalDeviance(model, data, fit.means)],
    ["Pearson chi2", pearsonChiSquare(model, data, fit.means)],
    ["Pseudo R-squ. (CS)", -Math.expm1((2 * (nullLogLikelihood(model, data, fit.scale) - fit.logLikelihood)) / n)],
    ["No. Observations", n],
    ["Df Residuals", n - coefficients],
    // statsmodels' GLM takes one degree for a constant whether or not the design has one.
    ["Df Model", coefficients - 1],
    ["Scale", fit.scale],
  ];
}
