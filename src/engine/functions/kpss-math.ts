/**
 * The KPSS stationarity test as statsmodels' `kpss` runs it: the residuals of the series about its
 * mean ("c") or a fitted line ("ct"), η = Σ(partial sums)² / n² over the Newey-West variance with
 * Bartlett weights, and a p-value interpolated in the table of Kwiatkowski et al. (1992). The
 * statistic is unchanged when the series is multiplied by a constant, so it is first brought near 1
 * by a power of two (pairScale.ts), which is exact. Pure.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fitRegression } from "./linest-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { dot } from "./projection";

export const KPSS_REGRESSIONS = ["c", "ct"] as const;
export type KpssRegression = (typeof KPSS_REGRESSIONS)[number];
export const KPSS_LAG_RULES = ["auto", "legacy"] as const;
export type KpssLags = (typeof KPSS_LAG_RULES)[number] | number;

// The 10%, 5%, 2.5% and 1% critical values, as statsmodels writes them.
const CRITICAL: Readonly<Record<KpssRegression, readonly number[]>> = { c: [0.347, 0.463, 0.574, 0.739], ct: [0.119, 0.146, 0.176, 0.216] };
const LEVELS = [0.1, 0.05, 0.025, 0.01];
const LEVEL_LABELS = ["10%", "5%", "2.5%", "1%"];
// Hobijn et al. (1998): covariance lags n^(2/9), then 1.1447·(ŝ²)^(1/3)·n^(1/3).
const AUTO_COVARIANCE_POWER = 2 / 9;
const AUTO_SCALE = 1.1447;
const CUBE_ROOT = 1 / 3;
// Schwert's rule, as "legacy": 12·(n/100)^(1/4).
const SCHWERT_SCALE = 12;
const SCHWERT_BASE = 100;
const SCHWERT_POWER = 0.25;

const mean = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0) / values.length;
function centred(values: readonly number[]): number[] {
  const centre = mean(values);
  return values.map((value) => value - centre);
}

/** The residuals about the mean ("c") or a fitted line on 1..n ("ct"). */
function kpssResiduals(values: readonly number[], regression: KpssRegression): number[] {
  if (regression === "c") return centred(values);
  return fitRegression({ ys: [...values], columns: [values.map((_, index) => index + 1)], byRows: false }, true).residuals;
}

/** Σ r_t·r_{t−lag}. */
const laggedProduct = (residuals: readonly number[], lag: number): number => dot(residuals.slice(lag), residuals.slice(0, residuals.length - lag));

/** `_kpss_autolag`: Hobijn et al.'s lags from the autocovariances up to n^(2/9); #DIV/0! where they sum to 0. */
function autoLags(residuals: readonly number[]): number | SpreadsheetError {
  const count = residuals.length;
  const covarianceLags = Math.floor(count ** AUTO_COVARIANCE_POWER);
  const products = Array.from({ length: covarianceLags }, (_, index) => laggedProduct(residuals, index + 1) / (count / 2));
  const s0 = products.reduce((total, product) => total + product, dot(residuals, residuals) / count);
  if (s0 === 0) return DIV_ZERO_ERROR;
  const s1 = products.reduce((total, product, index) => total + (index + 1) * product, 0);
  const lags = Math.floor(AUTO_SCALE * ((s1 / s0) * (s1 / s0)) ** CUBE_ROOT * count ** CUBE_ROOT);
  return Number.isFinite(lags) ? Math.min(lags, count - 1) : NUM_ERROR;
}

/** The lags used: "auto", "legacy", or a whole number from 0 below n (#NUM! otherwise). */
function usedLags(residuals: readonly number[], lags: KpssLags): number | SpreadsheetError {
  const count = residuals.length;
  if (lags === "auto") return autoLags(residuals);
  if (lags === "legacy") return Math.min(Math.ceil(SCHWERT_SCALE * (count / SCHWERT_BASE) ** SCHWERT_POWER), count - 1);
  return Number.isInteger(lags) && lags >= 0 && lags < count ? lags : NUM_ERROR;
}

/** `_sigma_est_kpss`: the long-run variance with Bartlett weights 1 − i/(lags + 1). */
const longRunVariance = (residuals: readonly number[], lags: number): number =>
  Array.from({ length: lags }, (_, index) => index + 1).reduce(
    (total, lag) => total + 2 * laggedProduct(residuals, lag) * (1 - lag / (lags + 1)),
    dot(residuals, residuals),
  ) / residuals.length;

/** η: the sum of the squared partial sums over n². */
function partialSumEnergy(residuals: readonly number[]): number {
  const partial = residuals.reduce<number[]>((sums, value) => {
    sums.push((sums.at(-1) ?? 0) + value);
    return sums;
  }, []);
  return dot(partial, partial) / residuals.length ** 2;
}

/** np.interp over the table, the critical values rising as the levels fall; clipped at its ends. */
function interpolatedLevel(statistic: number, critical: readonly number[]): number {
  const below = critical.findLastIndex((value) => value <= statistic);
  if (below === -1) return LEVELS[0] ?? 0;
  if (below === critical.length - 1) return LEVELS.at(-1) ?? 0;
  const [low, high] = [critical[below] ?? 0, critical[below + 1] ?? 0];
  const [lowLevel, highLevel] = [LEVELS[below] ?? 0, LEVELS[below + 1] ?? 0];
  return ((highLevel - lowLevel) / (high - low)) * (statistic - low) + lowLevel;
}

/** The p-value's label: statsmodels warns that the actual p is smaller or greater past the table's ends. */
function pLabel(statistic: number, critical: readonly number[]): string {
  if (statistic > (critical.at(-1) ?? 0)) return "p-value (actual is smaller)";
  return statistic < (critical[0] ?? 0) ? "p-value (actual is greater)" : "p-value";
}

/** Whether the residuals leave nothing: a constant series, or for "ct" a straight line. A residual no
 *  larger than the rounding the fit itself makes (n·ε of the largest value) counts as none. */
function residualsVanish(values: readonly number[], residuals: readonly number[]): boolean {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const rounding = values.length * Number.EPSILON * largest;
  return residuals.every((residual) => Math.abs(residual) <= rounding);
}

/** KPSS.TEST: the statistic, its p-value, the lags used and the four critical values, each beside its
 *  label; residuals that vanish are #DIV/0!, where statsmodels answers nan or fails. */
export function kpssTest(values: readonly number[], regression: KpssRegression, lags: KpssLags): CellValue[][] | SpreadsheetError {
  const scaled = scaledBy(values, scaleExponent(values));
  const residuals = kpssResiduals(scaled, regression);
  if (residualsVanish(scaled, residuals)) return DIV_ZERO_ERROR;
  const used = usedLags(residuals, lags);
  if (isSpreadsheetErrorValue(used)) return used;
  const variance = longRunVariance(residuals, used);
  if (!(variance > 0)) return DIV_ZERO_ERROR;
  const statistic = partialSumEnergy(residuals) / variance;
  const critical = CRITICAL[regression];
  const rows: CellValue[][] = [
    ["KPSS statistic", statistic],
    [pLabel(statistic, critical), interpolatedLevel(statistic, critical)],
    ["Lags used", used],
  ];
  return [...rows, ...critical.map((value, index) => [`Critical value (${LEVEL_LABELS[index] ?? ""})`, value])];
}
