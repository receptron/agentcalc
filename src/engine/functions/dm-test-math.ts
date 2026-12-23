/**
 * DM.TEST: the Diebold-Mariano test of equal accuracy of two forecasts, as statsmodels'
 * `diebold_mariano_test`: the loss differential d = loss(y, f₁) − loss(y, f₂), its mean over the Newey-West
 * (Bartlett) standard error with max(h − 1, ⌈n^⅓⌉) lags, judged against the normal, or with Harvey, Leybourne
 * and Newbold's small-sample factor against Student's t with n − 1 degrees of freedom. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { normalUpperTail, studentTwoTail } from "./distribution-math";
import { compensatedSum } from "./multivariate-sample-math";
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

/** Each row's loss of `first` less that of `second`, in floating point as statsmodels forms it. */
function lossDifferential(actual: readonly number[], first: readonly number[], second: readonly number[], loss: DmLoss): number[] {
  const power = powerOf(loss);
  const lossOf = (value: number, predicted: number): number =>
    power === undefined ? Math.abs((value - predicted) / value) : Math.abs(value - predicted) ** power;
  return actual.map((value, at) => lossOf(value, first[at] ?? 0) - lossOf(value, second[at] ?? 0));
}

/** statsmodels' default lags: ⌈n^⅓⌉ as numpy rounds n ** (1/3), but at least h − 1. */
export const defaultLags = (count: number, horizon: number): number => Math.max(horizon - 1, Math.ceil(count ** CUBE_ROOT));

interface Windows {
  /** The sums of the windows cut by an end, each named by its first or last value. */
  cut: number[];
  /** The sum of every centred value, rounding's remainder of 0, and how many windows hold every value. */
  whole: number;
  wholeCount: number;
}

/** Every window sum Sₖ of L + 1 consecutive centred values, the windows holding every value counted rather than
 *  listed, so a huge L costs nothing. */
function windowSums(values: readonly number[], centre: number, lags: number): Windows {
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
  return { cut: [...leading, ...trailing], whole: prefix[count] ?? 0, wholeCount: Math.max(0, lags - count + 1) };
}

/** The mean over its Newey-West standard error, √(Σ_{|l|≤L} (1 − |l|/(L + 1)) Σₜ uₜuₜ₋ₗ) / n, the Bartlett sum taken as
 *  Σₖ Sₖ² / (L + 1): the same sum, in time proportional to n. The values are divided by one power of two near their
 *  largest first (the statistic does not see it), so no sum or square overflows or underflows where statsmodels'
 *  lag products do not, and the mean is summed with compensation, so a nearly constant differential keeps its spread. */
function meanOverStandardError(differential: readonly number[], lags: number): number {
  const values = scaledBy(differential, scaleExponent(differential));
  const mean = compensatedSum(values) / values.length;
  const windows = windowSums(values, mean, lags);
  const squares = windows.cut.reduce((total, sum) => total + sum * sum, windows.wholeCount * windows.whole * windows.whole);
  return (mean / Math.sqrt(squares)) * values.length * Math.sqrt(lags + 1);
}

/** √((n − h)(n − h + 1)) / n, Harvey, Leybourne and Newbold's factor √((n + 1 − 2h + h(h − 1)/n) / n). */
const harveyFactor = (count: number, horizon: number): number => Math.sqrt((count - horizon) * (count - horizon + 1)) / count;

/** The differential's mean over its standard error; NaN for a differential that is the same at every row
 *  (statsmodels' infinite t). */
function studentized(differential: readonly number[], lags: number): number {
  if (differential.every((value) => value === differential[0])) return Number.NaN;
  return meanOverStandardError(differential, lags);
}

/** The statistic and its two-sided p-value; a differential of no spread (or one loss not finite, as mape's at
 *  an actual of 0) is #DIV/0!. A horizon past the pairs is #NUM!: no lag beyond the sample has an autocovariance, so
 *  statsmodels' answer there is only the rounding of the mean, amplified by the horizon. */
export function dieboldMariano(actual: number[], first: number[], second: number[], horizon: number, loss: DmLoss, harvey: boolean): Read<DmResult> {
  const differential = lossDifferential(actual, first, second, loss);
  const count = differential.length;
  if (horizon > count) return NUM_ERROR;
  const lags = defaultLags(count, horizon);
  const plain = studentized(differential, lags);
  if (!Number.isFinite(plain)) return DIV_ZERO_ERROR;
  if (!harvey) return { statistic: plain, pvalue: TWO_TAILS * normalUpperTail(Math.abs(plain)), lags };
  const statistic = harveyFactor(count, horizon) * plain;
  return { statistic, pvalue: studentTwoTail(Math.abs(statistic), count - 1), lags };
}
