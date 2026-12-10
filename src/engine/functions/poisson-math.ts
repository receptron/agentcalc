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
import { identified, linear, settled, type LogitData, type LogitFit } from "./logit-math";
import { inverse, type Matrix } from "./matrix-math";
import { dot } from "./projection";
import { sampleMean } from "./sampleMean";
import { logGamma } from "./special-functions";

type Read<T> = T | SpreadsheetError;

const MAX_ITERATIONS = 100;
// statsmodels' Poisson family starts IRLS from the mean of each count and the counts' mean.
const START_SHARE = 0.5;

/** Counts statsmodels can fit: numbers at least 0, not all 0 (where the constant would run to −∞). */
export const isCountOutcome = (ys: readonly number[]): boolean => ys.every((y) => y >= 0 && Number.isFinite(y)) && ys.some((y) => y > 0);

/** XᵀWv over the design's columns. */
const weightedMoments = (design: readonly number[][], weights: readonly number[], values: readonly number[]): number[] =>
  design.map((column) => column.reduce((sum, x, row) => sum + x * (weights[row] ?? 0) * (values[row] ?? 0), 0));

/** The information matrix XᵀWX, W the means. */
const information = (design: readonly number[][], means: readonly number[]): Matrix => design.map((left) => weightedMoments(design, means, left));

/** One IRLS step from the means: the coefficients of the weighted regression of the working response. */
function irlsStep({ ys, design }: LogitData, means: readonly number[]): Read<number[]> {
  const covariance = inverse(information(design, means));
  if (isSpreadsheetErrorValue(covariance)) return NUM_ERROR;
  const working = means.map((mean, row) => Math.log(mean) + ((ys[row] ?? 0) - mean) / mean);
  const moments = weightedMoments(design, means, working);
  const beta = covariance.map((row) => dot(row, moments));
  return beta.every(Number.isFinite) ? beta : NUM_ERROR;
}

const meansAt = (design: readonly number[][], beta: readonly number[]): number[] => (design[0] ?? []).map((_, row) => Math.exp(linear(design, beta, row)));

/** IRLS until a step settles, at most `remaining` more; #NUM! when it does not or fails on the way. */
function irlsFrom(data: LogitData, means: number[], beta: number[] | null, remaining: number): Read<number[]> {
  if (remaining === 0) return NUM_ERROR;
  const next = irlsStep(data, means);
  if (isSpreadsheetErrorValue(next)) return next;
  if (
    beta &&
    settled(
      next.map((value, j) => value - (beta[j] ?? 0)),
      next,
    )
  )
    return next;
  return irlsFrom(data, meansAt(data.design, next), next, remaining - 1);
}

/** Σ y·η − μ − ln Γ(y + 1). */
const logLikelihood = (ys: readonly number[], means: readonly number[]): number =>
  ys.reduce((sum, y, row) => sum + y * Math.log(means[row] ?? 1) - (means[row] ?? 0) - logGamma(y + 1), 0);

/** The maximum-likelihood fit, with the inverse information matrix and the log-likelihood. */
export function fitPoisson(data: LogitData): Read<LogitFit> {
  const mean = sampleMean(data.ys);
  const coefficients = irlsFrom(
    data,
    data.ys.map((y) => START_SHARE * (y + mean)),
    null,
    MAX_ITERATIONS,
  );
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const means = meansAt(data.design, coefficients);
  const fisher = information(data.design, means);
  const covariance = inverse(fisher);
  if (isSpreadsheetErrorValue(covariance) || !identified(fisher, covariance)) return NUM_ERROR;
  return { coefficients, covariance, logLikelihood: logLikelihood(data.ys, means) };
}

/** y ln(y/μ), 0 at y = 0. */
const deviancePart = (y: number, mean: number): number => (y === 0 ? 0 : y * Math.log(y / mean));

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
  const deviance = 2 * ys.reduce((sum, y, row) => sum + deviancePart(y, means[row] ?? 1) - (y - (means[row] ?? 0)), 0);
  const pearson = ys.reduce((sum, y, row) => sum + pearsonPart(y, means[row] ?? 1), 0);
  return [
    ["Log-Likelihood", fit.logLikelihood],
    ["Deviance", deviance],
    ["Pearson chi2", pearson],
    ["Pseudo R-squ. (CS)", -Math.expm1((2 * (nullLikelihood - fit.logLikelihood)) / ys.length)],
    ["No. Observations", ys.length],
    ["Df Residuals", ys.length - fit.coefficients.length],
    // statsmodels' GLM takes one degree for a constant whether or not the design has one.
    ["Df Model", fit.coefficients.length - 1],
  ];
}
