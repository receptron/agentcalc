/**
 * POISSON.REG's rules: Poisson regression with the log link, as statsmodels' `sm.GLM(y, X,
 * family=sm.families.Poisson()).fit()`, fitted by GLM's IRLS (glm-math.ts) on every x at a power of two near 1, so
 * x's units move the fit only by rounding; here are the counts it takes, the weighted regression GLM's steps solve, and the
 * summary rows. Data where a coefficient runs off to infinity (every count 0 where an x marks them) is #NUM!.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { deviance, poissonLogTerm } from "./binomialTerm";
import type { LogitData, LogitFit } from "./logit-math";
import { inverse, type Matrix } from "./matrix-math";
import { dot } from "./projection";
import { sampleMean } from "./sampleMean";
import { scaledBy, scaleExponent } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";

type Read<T> = T | SpreadsheetError;

/** Counts statsmodels can fit: numbers at least 0, not all 0 (where the constant would run to −∞). */
export const isCountOutcome = (ys: readonly number[]): boolean => ys.every((y) => y >= 0 && Number.isFinite(y)) && ys.some((y) => y > 0);

/** The counts' mean, worked on counts shifted to a largest near 1 so their sum does not pass the doubles. */
export function countAverage(ys: readonly number[]): number {
  const exponent = scaleExponent(ys);
  return timesPowerOfTwo(sampleMean(scaledBy(ys, exponent)), exponent);
}

/** XᵀWv over the design's columns. */
const weightedMoments = (design: readonly number[][], weights: readonly number[], values: readonly number[]): number[] =>
  design.map((column) => column.reduce((sum, x, row) => sum + x * (weights[row] ?? 0) * (values[row] ?? 0), 0));

/** The information matrix XᵀWX, W the weights (the means, for Poisson). */
export const information = (design: readonly number[][], weights: readonly number[]): Matrix => design.map((left) => weightedMoments(design, weights, left));

/** The coefficients of the weighted least-squares regression of the working response on the
 *  design, or #NUM! when XᵀWX is singular or a coefficient is not finite. */
export function weightedRegression(design: readonly number[][], weights: readonly number[], working: readonly number[]): Read<number[]> {
  const covariance = inverse(information(design, weights));
  if (isSpreadsheetErrorValue(covariance)) return NUM_ERROR;
  const moments = weightedMoments(design, weights, working);
  const beta = covariance.map((row) => dot(row, moments));
  return beta.every(Number.isFinite) ? beta : NUM_ERROR;
}

/** Σ y ln μ − μ − ln Γ(y + 1). */
const logLikelihood = (ys: readonly number[], means: readonly number[]): number => ys.reduce((sum, y, row) => sum + poissonLogTerm(y, means[row] ?? 1), 0);

/** y ln(y/μ) − (y − μ), half a unit deviance (μ at y = 0), by bd0 so a close fit does not cancel. */
const deviancePart = (y: number, mean: number): number => (y === 0 ? mean : deviance(y, mean));

/** (y − μ)² / μ, divided before it is squared so counts near the largest number do not overflow, or over √μ where a
 *  mean near the smallest double makes that ratio pass the doubles; μ at y = 0, where a mean rounded to 0 leaves 0/0. */
export function pearsonPart(y: number, mean: number): number {
  if (y === 0) return mean;
  const residual = y - mean;
  const ratio = residual / mean;
  return Number.isFinite(ratio) ? residual * ratio : (residual / Math.sqrt(mean)) ** 2;
}

/** The summary rows under the coefficient table, as statsmodels' GLM summary heads them. */
export function poissonRows({ ys }: LogitData, fit: LogitFit & { means: readonly number[] }): CellValue[][] {
  const { means } = fit;
  const average = countAverage(ys);
  const nullLikelihood = logLikelihood(
    ys,
    ys.map(() => average),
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
