/**
 * The Ljung-Box test of a series' autocorrelation, as statsmodels' `acorr_ljungbox`: at each lag k,
 * Q = n(n + 2) Σⱼ≤ₖ rⱼ² / (n − j), rⱼ the autocorrelation over n (statsmodels' `acf`, not adjusted), and
 * its p from χ² with k − model_df degrees of freedom.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper } from "./distribution-families-math";
import { autocovariances, deviations } from "./time-series-diagnostics-math";

type Read<T> = T | SpreadsheetError;

const HEADER = ["lag", "lb_stat", "lb_pvalue"];
// statsmodels' lags when none is given: n // 5, at most this many.
const MOST_DEFAULT_LAGS = 10;
const DEFAULT_LAG_SHARE = 5;

export const defaultLjungBoxLags = (count: number): number => Math.min(Math.floor(count / DEFAULT_LAG_SHARE), MOST_DEFAULT_LAGS);

/** Q at each lag 1..lags, the running sum of n(n + 2) rₖ² / (n − k). */
function statistics(centered: readonly number[], lags: number): number[] {
  const n = centered.length;
  const [variance = 0, ...covariances] = autocovariances(centered, lags, false);
  const terms = covariances.map((covariance, index) => (covariance / variance) ** 2 / (n - index - 1));
  return terms.map((_, index) => n * (n + 2) * terms.slice(0, index + 1).reduce((sum, term) => sum + term, 0));
}

/** LJUNGBOX.TEST: a header row, then lag, Q and p for each lag from 1 to `lags`, a whole number below
 *  the series' length; model_df a whole number from 0. Either out of range is #NUM!, a series that
 *  never varies #DIV/0!, and a lag with no degrees of freedom left (k ≤ model_df) has no p: #NUM!. */
export function ljungBox(values: readonly number[], lags: number, modelDf: number): Read<CellValue[][]> {
  if (!Number.isInteger(lags) || lags < 1 || lags >= values.length) return NUM_ERROR;
  if (!Number.isInteger(modelDf) || modelDf < 0) return NUM_ERROR;
  const centered = deviations(values);
  if (centered.every((value) => value === 0)) return DIV_ZERO_ERROR;
  const rows = statistics(centered, lags).map((q, index): CellValue[] => {
    const lag = index + 1;
    return [lag, q, lag > modelDf ? chiSquareUpper(q, lag - modelDf) : NUM_ERROR];
  });
  return [HEADER, ...rows];
}
