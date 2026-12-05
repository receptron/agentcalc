/**
 * FORECAST.ETS.STAT's statistics of a fitted model: its smoothing parameters, the error statistics the
 * fit scored over its holdout, and the timeline's step. Pure: the fit and the step in.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { HoltWintersFit } from "./etsHoltWinters";

// statistic_type 1 to 8, in Excel's order.
const STATISTICS: readonly ((fit: HoltWintersFit, step: number) => number)[] = [
  (fit) => fit.alpha,
  (fit) => fit.beta,
  (fit) => fit.gamma,
  (fit) => fit.mase,
  (fit) => fit.smape,
  (fit) => fit.mae,
  (fit) => fit.rmse,
  (_fit, step) => step,
];

/** The statistic numbered `type` (its whole part, 1 to 8); #NUM! for any other number or a non-finite result. */
export function etsStatistic(type: number, fit: HoltWintersFit, step: number): number | SpreadsheetError {
  const statistic = STATISTICS[Math.trunc(type) - 1];
  if (!(type >= 1) || !statistic) return NUM_ERROR;
  const value = statistic(fit, step);
  return Number.isFinite(value) ? value : NUM_ERROR;
}
