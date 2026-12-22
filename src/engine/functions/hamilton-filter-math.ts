/**
 * Hamilton's (2018) regression filter as statsmodels' `tsa.filters.hamilton_filter`: y at t + h regressed by least
 * squares on a constant and y at t, t − 1, …, t − p + 1; the fitted values are the trend, the residuals the cycle.
 */

import { leastSquaresSolution } from "./least-squares-solve-math";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";

export interface TrendCycle {
  trend: number[];
  cycle: number[];
}

/** The regressors for the value at `at`: 1 and the p values from h back. */
const regressorsAt = (values: readonly number[], at: number, horizon: number, lags: number): number[] => [
  1,
  ...Array.from({ length: lags }, (_, lag) => values[at - horizon - lag] ?? 0),
];

/** The trend and cycle of each value from the (h + p)-th on; the first h + p − 1 have none. Needs 2p + h values. */
export function hamiltonFilter(values: readonly number[], horizon: number, lags: number): TrendCycle | SpreadsheetError {
  const first = horizon + lags - 1;
  const targets = values.slice(first);
  const design = targets.map((_, offset) => regressorsAt(values, first + offset, horizon, lags));
  const coefficients = leastSquaresSolution(design, targets);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const trend = design.map((row) => row.reduce((sum, regressor, at) => sum + regressor * (coefficients[at] ?? 0), 0));
  return { trend, cycle: targets.map((value, at) => value - (trend[at] ?? 0)) };
}
