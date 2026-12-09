/**
 * The augmented Dickey-Fuller test as statsmodels' `adfuller` runs it: Δxₜ regressed on xₜ₋₁, the
 * deterministic terms and p lagged differences, the statistic the t of xₜ₋₁, with p chosen by an
 * information criterion over the rows every candidate shares and the chosen regression then run over
 * all the rows it can use. The statistic does not change when the series is multiplied by a constant,
 * so data far from 1 is first brought near it by a power of two (pairScale.ts), which is exact.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fitRegression } from "./linest-math";
import { mackinnonCriticalValues, mackinnonProbability, type AdfRegression } from "./mackinnon-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { dot } from "./projection";

type Read<T> = T | SpreadsheetError;

/** How the number of lagged differences is chosen: the least AIC or BIC, the last significant lag
 *  ("t-stat"), or the most allowed ("none"). */
export type AdfAutolag = "aic" | "bic" | "t-stat" | "none";

export const ADF_REGRESSIONS: readonly AdfRegression[] = ["c", "ct", "ctt", "n"];
export const ADF_AUTOLAGS: readonly AdfAutolag[] = ["aic", "bic", "t-stat", "none"];

// statsmodels' stop for "t-stat": the normal 95% quantile, as it writes it.
const T_STAT_STOP = 1.6448536269514722;
// Schwert's rule for the most lags: 12·(n/100)^(1/4).
const SCHWERT_SCALE = 12;
const SCHWERT_BASE = 100;
const SCHWERT_POWER = 0.25;
const TWO_PI = 2 * Math.PI;

const LABELS = ["ADF statistic", "p-value", "Lags used", "Observations", "Critical value (1%)", "Critical value (5%)", "Critical value (10%)"];

/** How many trend terms a regression adds beside the constant's: c 1, ct 2, ctt 3, n 0. */
const trendCount = (regression: AdfRegression): number => (regression === "n" ? 0 : regression.length);

/** The most lags allowed: n/2 − terms − 1, the default the smaller of that and Schwert's rule. */
const adfLagLimit = (count: number, regression: AdfRegression): number => Math.floor(count / 2) - trendCount(regression) - 1;
const defaultAdfLags = (count: number, regression: AdfRegression): number =>
  Math.min(adfLagLimit(count, regression), Math.ceil(SCHWERT_SCALE * (count / SCHWERT_BASE) ** SCHWERT_POWER));

/** One regression's results: the t of each column (the level first, then each lag), the residual sum
 *  of squares, the rows and the number of coefficients. */
interface AdfFit {
  t: number[];
  ssr: number;
  rows: number;
  terms: number;
}

/** Δxᵢ on xᵢ and Δxᵢ₋₁..Δxᵢ₋ₗ for each i from `depth`, with the trend columns 1..rows (and their squares). */
function adfColumns(values: readonly number[], lags: number, depth: number, regression: AdfRegression): { ys: number[]; columns: number[][] } {
  const differences = values.slice(1).map((value, index) => value - (values[index] ?? 0));
  const ys = differences.slice(depth);
  const level = values.slice(depth, values.length - 1);
  const lagged = Array.from({ length: lags }, (_, offset) => differences.slice(depth - offset - 1, differences.length - offset - 1));
  const trend = ys.map((_, index) => index + 1);
  const trends = regression === "ct" || regression === "ctt" ? [trend] : [];
  return { ys, columns: [level, ...lagged, ...trends, ...(regression === "ctt" ? [trend.map((t) => t * t)] : [])] };
}

/** The least-squares fit of one ADF regression; a column the others already explain, or no residual
 *  degrees of freedom or spread left, is #NUM!. */
function adfFit(values: readonly number[], lags: number, depth: number, regression: AdfRegression): Read<AdfFit> {
  const { ys, columns } = adfColumns(values, lags, depth, regression);
  const fit = fitRegression({ ys, columns, byRows: false }, regression !== "n");
  const terms = columns.length + (regression === "n" ? 0 : 1);
  const ssr = dot(fit.residuals, fit.residuals);
  const residualVariance = ssr / (ys.length - terms);
  if (!fit.kept.every(Boolean) || !(residualVariance > 0 && Number.isFinite(residualVariance))) return NUM_ERROR;
  const t = fit.coefficients.map((coefficient, index) => coefficient / Math.sqrt(residualVariance * (fit.inverseDiagonal[index] ?? 0)));
  return { t, ssr, rows: ys.length, terms };
}

/** −2·log-likelihood of a Gaussian regression, plus the criterion's penalty on its coefficients. */
function informationCriterion({ ssr, rows, terms }: AdfFit, autolag: AdfAutolag): number {
  const fitTerm = rows * (Math.log(TWO_PI) + Math.log(ssr / rows) + 1);
  return fitTerm + (autolag === "bic" ? Math.log(rows) : 2) * terms;
}

/** The lag statsmodels' `_autolag` picks among 0..most, each fitted over the rows the most lags leave:
 *  the least AIC or BIC (the fewer lags on a tie), or for "t-stat" the most lags whose last one has
 *  |t| of at least the normal 95% quantile, 0 when none has. */
function chosenLag(fits: AdfFit[], autolag: AdfAutolag): number {
  if (autolag === "t-stat") {
    const significant = fits.findLastIndex((fit, lag) => Math.abs(fit.t[lag] ?? 0) >= T_STAT_STOP);
    return Math.max(significant, 0);
  }
  const criteria = fits.map((fit) => informationCriterion(fit, autolag));
  return criteria.reduce((best, criterion, lag) => (criterion < (criteria[best] ?? Infinity) ? lag : best), 0);
}

/** Whether a regression with `lag` lags over the rows `depth` lags leave has a residual degree of freedom:
 *  without one its t is undefined, and statsmodels' −∞ AIC for it would win every search. */
const leavesDegrees = (count: number, lag: number, depth: number, regression: AdfRegression): boolean =>
  count - 1 - depth > lag + 1 + trendCount(regression) + (regression === "n" ? 0 : 1);

/** The lags used: `most` with "none", otherwise the one chosen among the lags 0..most that leave a
 *  residual degree of freedom, or the first failed fit. */
function usedLag(values: readonly number[], most: number, regression: AdfRegression, autolag: AdfAutolag): Read<number> {
  if (autolag === "none") return most;
  const searched = Array.from({ length: most + 1 }, (_, lag) => lag).filter((lag) => leavesDegrees(values.length, lag, most, regression));
  const fits = searched.map((lag) => adfFit(values, lag, most, regression));
  const failed = fits.find(isSpreadsheetErrorValue);
  return (
    failed ??
    chosenLag(
      fits.filter((fit): fit is AdfFit => !isSpreadsheetErrorValue(fit)),
      autolag,
    )
  );
}

/** ADFULLER: the statistic, its p value, the lags used, the observations and the 1%, 5% and 10%
 *  critical values, each beside its label. `most` lags (the default when null) must be a whole number
 *  from 0 to n/2 − terms − 1 (#NUM! otherwise); a series that never varies is #DIV/0!, whatever its length, as statsmodels checks that first.
 *  A lag that leaves no residual degree of freedom is #NUM! where statsmodels reports a t of 0. */
export function augmentedDickeyFuller(values: readonly number[], most: number | null, regression: AdfRegression, autolag: AdfAutolag): Read<CellValue[][]> {
  if (values.every((value) => value === values[0])) return DIV_ZERO_ERROR;
  const limit = most ?? defaultAdfLags(values.length, regression);
  if (!Number.isInteger(limit) || limit < 0 || limit > adfLagLimit(values.length, regression)) return NUM_ERROR;
  const scaled = scaledBy(values, scaleExponent(values));
  const lag = usedLag(scaled, limit, regression, autolag);
  if (isSpreadsheetErrorValue(lag)) return lag;
  const fit = adfFit(scaled, lag, lag, regression);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const statistic = fit.t[0] ?? 0;
  const answers = [statistic, mackinnonProbability(statistic, regression), lag, fit.rows, ...mackinnonCriticalValues(regression, fit.rows)];
  return LABELS.map((label, index) => [label, answers[index] ?? NUM_ERROR]);
}
