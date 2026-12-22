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

/** The power of |error| a loss takes, or undefined for mape's |error / actual|. */
const powerOf = (loss: DmLoss): number | undefined => (typeof loss === "number" ? loss : loss === "mse" ? SQUARE : loss === "mape" ? undefined : 1);

/** Each row's loss of `first` less that of `second`. A power loss is taken of the errors divided by one power of two
 *  near their largest magnitude: that multiplies every difference alike, which the statistic does not see. */
function lossDifferential(actual: readonly number[], first: readonly number[], second: readonly number[], loss: DmLoss): number[] {
  const errorsA = actual.map((value, at) => value - (first[at] ?? 0));
  const errorsB = actual.map((value, at) => value - (second[at] ?? 0));
  const power = powerOf(loss);
  if (power === undefined) return errorsA.map((error, at) => Math.abs(error / (actual[at] ?? 0)) - Math.abs((errorsB[at] ?? 0) / (actual[at] ?? 0)));
  const exponent = scaleExponent([...errorsA, ...errorsB]);
  const [a, b] = [scaledBy(errorsA, exponent), scaledBy(errorsB, exponent)];
  return a.map((error, at) => Math.abs(error) ** power - Math.abs(b[at] ?? 0) ** power);
}

/** statsmodels' default lags: ⌈n^⅓⌉ as numpy rounds n ** (1/3), but at least h − 1. */
export const defaultLags = (count: number, horizon: number): number => Math.max(horizon - 1, Math.ceil(count ** CUBE_ROOT));

/** The Newey-West long-run variance of the mean of `values`: (Σuₜ² + 2 Σₗ (1 − l/(L + 1)) Σₜ uₜuₜ₋ₗ) / n²; a lag
 *  at or past n has no pair of points, so the sum stops before it. */
function meanVariance(values: readonly number[], lags: number): number {
  const centre = values.reduce((sum, value) => sum + value, 0) / values.length;
  const centred = values.map((value) => value - centre);
  const lagged = (lag: number): number => centred.slice(lag).reduce((sum, value, at) => sum + value * (centred[at] ?? 0), 0);
  const weights = Array.from({ length: Math.min(lags, values.length - 1) }, (_, index) => index + 1);
  const total = weights.reduce((sum, lag) => sum + SQUARE * (1 - lag / (lags + 1)) * lagged(lag), lagged(0));
  return total / (values.length * values.length);
}

/** √((n + 1 − 2h + h(h − 1)/n) / n), Harvey, Leybourne and Newbold's factor. */
const harveyFactor = (count: number, horizon: number): number => Math.sqrt((count + 1 - SQUARE * horizon + (horizon * (horizon - 1)) / count) / count);

/** The differential's mean over its standard error, the differential divided by one power of two near its largest
 *  magnitude first; NaN for a differential that is the same at every row (statsmodels' infinite t). */
function studentized(differential: readonly number[], lags: number): number {
  if (differential.every((value) => value === differential[0])) return Number.NaN;
  const scaled = scaledBy(differential, scaleExponent(differential));
  return scaled.reduce((sum, value) => sum + value, 0) / scaled.length / Math.sqrt(meanVariance(scaled, lags));
}

/** The statistic and its two-sided p-value; a differential of no spread (or one loss not finite, as mape's at
 *  an actual of 0) is #DIV/0!. Harvey's square is (n − h)(n − h + 1)/n², never negative for a whole h. */
export function dieboldMariano(actual: number[], first: number[], second: number[], horizon: number, loss: DmLoss, harvey: boolean): Read<DmResult> {
  const differential = lossDifferential(actual, first, second, loss);
  const count = differential.length;
  const lags = defaultLags(count, horizon);
  const plain = studentized(differential, lags);
  if (!Number.isFinite(plain)) return DIV_ZERO_ERROR;
  if (!harvey) return { statistic: plain, pvalue: TWO_TAILS * normalUpperTail(Math.abs(plain)), lags };
  const statistic = harveyFactor(count, horizon) * plain;
  return { statistic, pvalue: studentTwoTail(Math.abs(statistic), count - 1), lags };
}
