/**
 * DM.TEST: the Diebold-Mariano test of equal accuracy of two forecasts, as statsmodels'
 * `diebold_mariano_test`: the loss differential d = loss(y, f₁) − loss(y, f₂), its mean over the Newey-West
 * (Bartlett) standard error with max(h − 1, ⌈n^⅓⌉) lags, judged against the normal, or with Harvey, Leybourne
 * and Newbold's small-sample factor against Student's t with n − 1 degrees of freedom. Pure.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { normalUpperTail, studentTwoTail } from "./distribution-math";
import { scaleExponent, scaledBy } from "./pairScale";

type Read<T> = T | SpreadsheetError;

export const DM_LOSS_WORDS = ["mse", "mae", "mad", "mape"] as const;
/** A named loss, or the power p of |y − f|^p. */
export type DmLoss = (typeof DM_LOSS_WORDS)[number] | number;

export interface DmResult {
  statistic: number;
  pvalue: number;
  lags: number;
}

const SQUARE = 2;
const CUBE_ROOT = 1 / 3;
const TWO_TAILS = 2;

function lossOf(loss: DmLoss): (actual: number, forecast: number) => number {
  if (typeof loss === "number") return (actual, forecast) => Math.abs(actual - forecast) ** loss;
  if (loss === "mse") return (actual, forecast) => (actual - forecast) ** SQUARE;
  if (loss === "mape") return (actual, forecast) => Math.abs((actual - forecast) / actual);
  return (actual, forecast) => Math.abs(actual - forecast);
}

/** statsmodels' default lags: ⌈n^⅓⌉ as numpy rounds n ** (1/3), but at least h − 1. */
export const defaultLags = (count: number, horizon: number): number => Math.max(horizon - 1, Math.ceil(count ** CUBE_ROOT));

/** The Newey-West long-run variance of the mean of `values`: (Σuₜ² + 2 Σₗ (1 − l/(L + 1)) Σₜ uₜuₜ₋ₗ) / n². */
function meanVariance(values: readonly number[], lags: number): number {
  const centre = values.reduce((sum, value) => sum + value, 0) / values.length;
  const centred = values.map((value) => value - centre);
  const lagged = (lag: number): number => centred.slice(lag).reduce((sum, value, at) => sum + value * (centred[at] ?? 0), 0);
  const weights = Array.from({ length: lags }, (_, index) => index + 1);
  const total = weights.reduce((sum, lag) => sum + SQUARE * (1 - lag / (lags + 1)) * lagged(lag), lagged(0));
  return total / (values.length * values.length);
}

/** √((n + 1 − 2h + h(h − 1)/n) / n), Harvey, Leybourne and Newbold's factor. */
const harveyFactor = (count: number, horizon: number): number => Math.sqrt((count + 1 - SQUARE * horizon + (horizon * (horizon - 1)) / count) / count);

/** The statistic and its two-sided p-value; a differential of no spread (or one loss not finite, as mape's at
 *  an actual of 0) is #DIV/0!. Harvey's square is (n − h)(n − h + 1)/n², never negative for a whole h. */
export function dieboldMariano(actual: number[], first: number[], second: number[], horizon: number, loss: DmLoss, harvey: boolean): Read<DmResult> {
  const exponent = scaleExponent([...actual, ...first, ...second]);
  const [y, a, b] = [actual, first, second].map((values) => scaledBy(values, exponent));
  const score = lossOf(loss);
  const differential = (y ?? []).map((value, at) => score(value, a?.[at] ?? 0) - score(value, b?.[at] ?? 0));
  const count = differential.length;
  const lags = defaultLags(count, horizon);
  const variance = meanVariance(differential, lags);
  const plain = differential.reduce((sum, value) => sum + value, 0) / count / Math.sqrt(variance);
  if (!Number.isFinite(plain)) return DIV_ZERO_ERROR;
  if (!harvey) return { statistic: plain, pvalue: TWO_TAILS * normalUpperTail(Math.abs(plain)), lags };
  const statistic = harveyFactor(count, horizon) * plain;
  return { statistic, pvalue: studentTwoTail(Math.abs(statistic), count - 1), lags };
}
