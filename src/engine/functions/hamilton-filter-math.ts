/**
 * Hamilton's (2018) regression filter as statsmodels' `tsa.filters.hamilton_filter`: y at t + h regressed by least
 * squares on a constant and y at t, t − 1, …, t − p + 1; the fitted values are the trend, the residuals the cycle.
 * The fit is the projection onto the design's kept left singular vectors, so no coefficient is formed to overflow.
 */

import { dot, transpose } from "./linear-algebra-math";
import { compensatedDot } from "./compensatedDot";
import { exactDot } from "./exact-residual-math";
import { twoSum } from "./double-double-math";
import { tallKeptSvd } from "./svd-math";
import { scaledBy, scaleExponent } from "./pairScale";
import { saturatedPowerOfTwo } from "./overflowSaturation";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";

// statsmodels' OLS takes the design's pseudo-inverse with pinv_extended's rcond: singular values at or below this
// fraction of the largest are dropped, so a nearly dependent lag is left out as statsmodels leaves it out.
const RANK_CUTOFF = 1e-15;
// The fit's sweeps cost about rows·(p + 1)² steps; past this many the call is #NUM!, to bound the work per sweep.
const HAMILTON_WORK_LIMIT = 4_000_000;

export interface TrendCycle {
  trend: number[];
  cycle: number[];
}

/** Whether the fit of `count` values at horizon h and p lags fits the work limit. */
export const fitsWorkLimit = (count: number, horizon: number, lags: number): boolean => (count - horizon - lags + 1) * (lags + 1) ** 2 <= HAMILTON_WORK_LIMIT;

/** The regressors for the value at `at`: 1 and the p values from h back. */
const regressorsAt = (values: readonly number[], at: number, horizon: number, lags: number): number[] => [
  1,
  ...Array.from({ length: lags }, (_, lag) => values[at - horizon - lag] ?? 0),
];

/** `targets` projected onto the orthonormal columns of `u`. */
const projected = (u: readonly number[][], targets: readonly number[]): number[] => {
  const weights = transpose([...u]).map((direction) => compensatedDot(direction, targets));
  return u.map((row) => dot(row, weights));
};

/** Each target less its fit as a rounded difference and that difference's exact rounding error, so the residual's
 *  projection sees the residual itself rather than its rounding, which for a tiny fit beside large targets dominates. */
const exactResiduals = (targets: readonly number[], fit: readonly number[]): [number, number][] => targets.map((value, at) => twoSum(value, -(fit[at] ?? 0)));

/** The exact residual's projection onto the orthonormal columns of `u`: each weight sums the residual's two parts at once. */
function projectedResidual(u: readonly number[][], residuals: readonly [number, number][]): number[] {
  const [rounded, errors] = [residuals.map(([value]) => value), residuals.map(([, error]) => error)];
  const weights = transpose([...u]).map((direction) => exactDot([...direction, ...direction], [...rounded, ...errors]));
  return u.map((row) => dot(row, weights));
}

/** The projection of `targets`, refined once by projecting its residual: the kept columns are orthonormal only to
 *  rounding, which near the largest number is enough to carry an exact fit past it. */
function refinedProjection(u: readonly number[][], targets: readonly number[]): number[] {
  const first = projected(u, targets);
  const correction = projectedResidual(u, exactResiduals(targets, first));
  return first.map((value, at) => value + (correction[at] ?? 0));
}

/** A target less its fitted value: at the targets' own scale, where a small target keeps its digits, unless that
 *  overflows; then in the scaled space, since a fitted value past the largest number can leave a residual within it. */
function residual(target: number, trend: number, scaledTarget: number, scaledTrend: number, exponent: number): number {
  const direct = target - trend;
  return Number.isFinite(direct) ? direct : saturatedPowerOfTwo(scaledTarget - scaledTrend, exponent);
}

/** The trend and cycle of each value from the (h + p)-th on; the first h + p − 1 have none. Needs 2p + h values. */
export function hamiltonFilter(values: readonly number[], horizon: number, lags: number): TrendCycle | SpreadsheetError {
  const first = horizon + lags - 1;
  const targets = values.slice(first);
  const design = targets.map((_, offset) => regressorsAt(values, first + offset, horizon, lags));
  const svd = tallKeptSvd(design, RANK_CUTOFF);
  if (isSpreadsheetErrorValue(svd)) return svd;
  const exponent = scaleExponent(targets);
  const scaledTargets = scaledBy(targets, exponent);
  const scaledTrend = refinedProjection(svd.u, scaledTargets);
  const trend = scaledTrend.map((value) => saturatedPowerOfTwo(value, exponent));
  return { trend, cycle: targets.map((value, at) => residual(value, trend[at] ?? 0, scaledTargets[at] ?? 0, scaledTrend[at] ?? 0, exponent)) };
}
