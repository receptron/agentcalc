/**
 * The partial autocorrelation by lag and the cross-correlation by lag, as statsmodels' `pacf` and
 * `ccf` compute them. Each is unchanged when the data is multiplied by a constant, so data far from 1
 * is first brought near it by a power of two (pairScale.ts), which is exact.
 */

import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fitRegression } from "./linest-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { dot } from "./projection";
import { sampleMean } from "./sampleMean";

type Read<T> = T | SpreadsheetError;

export type PacfMethod = "ywadjusted" | "ywmle" | "ols";

/** statsmodels' names for each method this answers, its short names included. */
export const PACF_METHOD_NAMES: Readonly<Record<string, PacfMethod>> = { ywadjusted: "ywadjusted", yw: "ywadjusted", ywmle: "ywmle", ywm: "ywmle", ols: "ols" };

const nearOne = (values: readonly number[]): number[] => scaledBy(values, scaleExponent(values));

/** Each value less the mean, after the values are brought near 1. */
export function deviations(values: readonly number[]): number[] {
  const scaled = nearOne(values);
  const center = sampleMean(scaled);
  return scaled.map((value) => value - center);
}

/** statsmodels' number of lags when none is given: 10·log₁₀(n) truncated, at most n/2 − 1, at least 1. */
export const defaultPacfLags = (count: number): number => Math.max(Math.min(Math.trunc(10 * Math.log10(count)), Math.floor(count / 2) - 1), 1);

/** The autocovariances at lags 0..order: Σ dₜdₜ₊ₖ over n − k (adjusted) or over n. */
export function autocovariances(centered: readonly number[], order: number, adjusted: boolean): number[] {
  const n = centered.length;
  return Array.from({ length: order + 1 }, (_, lag) => dot(centered.slice(0, n - lag), centered.slice(lag)) / (adjusted ? n - lag : n));
}

/** The last coefficient of each Yule-Walker system of order 1..order, by the Levinson-Durbin recursion;
 *  a lag whose system is singular, and each lag after it, is #NUM!. */
function reflections(covariances: readonly number[], order: number): Read<number>[] {
  const state: { coefficients: number[]; error: number } = { coefficients: [], error: covariances[0] ?? 0 };
  return Array.from({ length: order }, (_, index) => {
    if (!(state.error !== 0 && Number.isFinite(state.error))) return NUM_ERROR;
    const past = state.coefficients.reduce((sum, coefficient, j) => sum + coefficient * (covariances[index - j] ?? 0), 0);
    const reflection = ((covariances[index + 1] ?? 0) - past) / state.error;
    state.coefficients = [...state.coefficients.map((coefficient, j) => coefficient - reflection * (state.coefficients[index - 1 - j] ?? 0)), reflection];
    state.error *= 1 - reflection * reflection;
    return reflection;
  });
}

/** The partial autocorrelation at `lag` by least squares: xₜ on a constant and xₜ₋₁..xₜ₋ₖ, for t from k;
 *  a regression that cannot tell its lags apart (more terms than rows, or collinear lags) is #NUM!. */
function olsPartial(values: readonly number[], lag: number): Read<number> {
  const ys = values.slice(lag);
  const columns = Array.from({ length: lag }, (_, offset) => values.slice(lag - offset - 1, values.length - offset - 1));
  const fit = fitRegression({ ys, columns, byRows: false }, true);
  return fit.kept.every(Boolean) ? (fit.coefficients[lag - 1] ?? NUM_ERROR) : NUM_ERROR;
}

/** PACF: 1 at lag 0, then the partial autocorrelation at each lag up to `lags`, a whole number from 1
 *  to half the values (#NUM! otherwise). Values that never vary have none (#DIV/0!). */
export function partialAutocorrelation(values: readonly number[], lags: number, method: PacfMethod): Read<CellValue[]> {
  if (!Number.isInteger(lags) || lags < 1 || lags > Math.floor(values.length / 2)) return NUM_ERROR;
  const centered = deviations(values);
  if (centered.every((value) => value === 0)) return DIV_ZERO_ERROR;
  if (method === "ols") {
    const scaled = nearOne(values);
    return [1, ...Array.from({ length: lags }, (_, offset) => olsPartial(scaled, offset + 1))];
  }
  return [1, ...reflections(autocovariances(centered, lags, method === "ywadjusted"), lags)];
}

/** The standard deviation (over n) of values already less their mean. */
const spread = (centered: readonly number[]): number => Math.sqrt(dot(centered, centered) / centered.length);

/** CCF: the correlation of xₜ₊ₖ with yₜ at each lag k from 0 to count − 1, the covariance over the
 *  n − k overlapping pairs (adjusted) or over n, divided by both standard deviations. The series must
 *  be as long as each other (#N/A), count a whole number from 1 to their length (#NUM!), and a series
 *  that never varies has none (#DIV/0!). */
export function crossCorrelation(x: readonly number[], y: readonly number[], count: number, adjusted: boolean): Read<number[]> {
  const n = x.length;
  if (y.length !== n) return NA_ERROR;
  if (!Number.isInteger(count) || count < 1 || count > n) return NUM_ERROR;
  const [dx, dy] = [deviations(x), deviations(y)];
  const scale = spread(dx) * spread(dy);
  if (scale === 0) return DIV_ZERO_ERROR;
  return Array.from({ length: count }, (_, lag) => dot(dx.slice(lag), dy.slice(0, n - lag)) / (adjusted ? n - lag : n) / scale);
}
