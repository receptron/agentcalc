/**
 * DM.TEST: the Diebold-Mariano test of equal accuracy of two forecasts, as statsmodels'
 * `diebold_mariano_test`: the loss differential d = loss(y, f₁) − loss(y, f₂), its mean over the Newey-West
 * (Bartlett) standard error with max(h − 1, ⌈n^⅓⌉) lags, judged against the normal, or with Harvey, Leybourne
 * and Newbold's small-sample factor against Student's t with n − 1 degrees of freedom. Pure.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { normalUpperTail, studentTwoTail } from "./distribution-math";
import { compensatedSum } from "./multivariate-sample-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";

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

/** Each row's loss of `first` less that of `second`, in floating point as statsmodels forms it. */
function lossDifferential(actual: readonly number[], first: readonly number[], second: readonly number[], loss: DmLoss): number[] {
  const power = powerOf(loss);
  const lossOf = (value: number, predicted: number): number =>
    power === undefined ? Math.abs((value - predicted) / value) : Math.abs(value - predicted) ** power;
  return actual.map((value, at) => lossOf(value, first[at] ?? 0) - lossOf(value, second[at] ?? 0));
}

/** statsmodels' default lags: ⌈n^⅓⌉ as numpy rounds n ** (1/3), but at least h − 1. */
export const defaultLags = (count: number, horizon: number): number => Math.max(horizon - 1, Math.ceil(count ** CUBE_ROOT));

/** Every window sum Sₖ of L + 1 consecutive centred values, windows cut by the ends included and those holding every
 *  value left out (they sum to 0), each named by its first or last value so a huge L costs nothing. */
function windowSums(values: readonly number[], centre: number, lags: number): number[] {
  const count = values.length;
  const prefix = values.reduce<number[]>(
    (sums, value) => {
      sums.push((sums[sums.length - 1] ?? 0) + (value - centre));
      return sums;
    },
    [0],
  );
  const leading = Array.from({ length: count }, (_, end) => (prefix[end + 1] ?? 0) - (prefix[Math.max(0, end - lags)] ?? 0));
  const trailing = Array.from({ length: Math.min(lags, count - 1) }, (_, at) => (prefix[count] ?? 0) - (prefix[count - 1 - at] ?? 0));
  return [...leading, ...trailing];
}

/** The mean over its Newey-West standard error, √(Σ_{|l|≤L} (1 − |l|/(L + 1)) Σₜ uₜuₜ₋ₗ) / n, the Bartlett sum taken as
 *  Σₖ Sₖ² / (L + 1): the same sum, in time proportional to n. The mean is summed with compensation, so a nearly
 *  constant differential keeps its spread, and it and the sums are divided by one power of two before the squares,
 *  so neither overflows nor underflows where statsmodels' lag products do not. */
function meanOverStandardError(values: readonly number[], lags: number): number {
  const mean = compensatedSum(values) / values.length;
  const sums = windowSums(values, mean, lags);
  const exponent = scaleExponent(sums);
  const root = Math.sqrt(scaledBy(sums, exponent).reduce((total, sum) => total + sum * sum, 0));
  return (timesPowerOfTwo(mean, -exponent) / root) * values.length * Math.sqrt(lags + 1);
}

/** √((n − h)(n − h + 1)) / n, Harvey, Leybourne and Newbold's factor √((n + 1 − 2h + h(h − 1)/n) / n), with each
 *  factor rooted apart so a large h does not overflow. */
const harveyFactor = (count: number, horizon: number): number => (Math.sqrt(Math.abs(count - horizon)) * Math.sqrt(Math.abs(count - horizon + 1))) / count;

/** The differential's mean over its standard error; NaN for a differential that is the same at every row
 *  (statsmodels' infinite t). */
function studentized(differential: readonly number[], lags: number): number {
  if (differential.every((value) => value === differential[0])) return Number.NaN;
  return meanOverStandardError(differential, lags);
}

/** The statistic and its two-sided p-value; a differential of no spread (or one loss not finite, as mape's at
 *  an actual of 0) is #DIV/0!. */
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
