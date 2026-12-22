/**
 * The tables ARIMA and STATESPACE.LEVEL spill, laid out as statsmodels prints and frames them: the parameter
 * table of its summary (coef, std err, z, P>|z| and the 95% interval) with the log-likelihood and information
 * criteria under it, and get_forecast(...).summary_frame()'s mean, standard error and 95% bounds.
 */

import { NA_ERROR, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { ArimaSpec } from "./arima-model-math";
import { normalUpperQuantile, normalUpperTail } from "./distribution-math";
import type { Matrix } from "./matrix-math";

// The two-sided 95% interval's tail share on each side.
const TAIL_SHARE = 0.025;
const HEADER = ["", "coef", "std err", "z", "P>|z|", "[0.025", "0.975]"];
const FORECAST_HEADER = ["mean", "mean_se", "mean_ci_lower", "mean_ci_upper"];

const lags = (count: number, step: number, prefix: string): string[] => Array.from({ length: count }, (_, i) => `${prefix}${(i + 1) * step}`);

/** statsmodels' parameter names: the regressors (trend columns first), ar.L…, ma.L…, ar.S.L…, ma.S.L…, sigma2. */
export function arimaNames(spec: ArimaSpec, trendNames: readonly string[]): string[] {
  const exog = Array.from({ length: spec.regressors - trendNames.length }, (_, i) => `x${i + 1}`);
  return [
    ...trendNames,
    ...exog,
    ...lags(spec.p, 1, "ar.L"),
    ...lags(spec.q, 1, "ma.L"),
    ...lags(spec.seasonalP, spec.period, "ar.S.L"),
    ...lags(spec.seasonalQ, spec.period, "ma.S.L"),
    "sigma2",
  ];
}

/** One parameter's row; its error #NUM! when the covariance could not be had. */
export function parameterRow(name: string, value: number, variance: number | null): CellValue[] {
  if (variance === null || !(variance >= 0)) return [name, value, NUM_ERROR, NUM_ERROR, NUM_ERROR, NUM_ERROR, NUM_ERROR];
  const error = Math.sqrt(variance);
  const z = value / error;
  const reach = normalUpperQuantile(TAIL_SHARE) * error;
  return [name, value, error, z, 2 * normalUpperTail(Math.abs(z)), value - reach, value + reach];
}

/** What a fit's summary is made from. */
export interface FitSummary {
  names: string[];
  params: number[];
  covariance: Matrix | null;
  logLikelihood: number;
  /** The points the likelihood counts the burn from: every point, missing ones included, as statsmodels' nobs. */
  points: number;
  burn: number;
}

/** statsmodels' information criteria, k the parameter count and nobs_effective = points − burn; AICc is +∞ where
 *  nobs_effective − k − 1 is not positive, as statsmodels'. */
export function arimaCriteria({ params, logLikelihood, points, burn }: Pick<FitSummary, "params" | "logLikelihood" | "points" | "burn">) {
  const count = params.length;
  const effective = points - burn;
  const deviance = -2 * logLikelihood;
  const aic = deviance + 2 * count;
  return {
    aic,
    aicc: effective - count - 1 > 0 ? aic + (2 * count * (count + 1)) / (effective - count - 1) : Number.POSITIVE_INFINITY,
    bic: deviance + count * Math.log(effective),
    hqic: deviance + 2 * count * Math.log(Math.log(effective)),
  };
}

/** The log-likelihood and the information criteria. */
function criteriaRows(summary: FitSummary): CellValue[][] {
  const { aic, bic, hqic } = arimaCriteria(summary);
  return [
    ["Log Likelihood", summary.logLikelihood],
    ["AIC", aic],
    ["BIC", bic],
    ["HQIC", hqic],
    ["No. Observations", summary.points],
  ];
}

/** The parameter table under its header, then the criteria rows padded to its width. */
export function summaryTable(summary: FitSummary): CellValue[][] {
  const padding = HEADER.slice(2).map(() => "");
  const rows = summary.names.map((name, i) => parameterRow(name, summary.params[i] ?? 0, summary.covariance?.[i]?.[i] ?? null));
  return [HEADER, ...rows, ...criteriaRows(summary).map((row) => row.concat(padding))];
}

/** The forecasts under summary_frame's header: mean, standard error and the 95% bounds. */
export function forecastTable(forecasts: readonly { mean: number; variance: number }[]): CellValue[][] {
  const quantile = normalUpperQuantile(TAIL_SHARE);
  const rows = forecasts.map(({ mean, variance }) => {
    const error = Math.sqrt(variance);
    return [mean, error, mean - quantile * error, mean + quantile * error];
  });
  return [FORECAST_HEADER, ...rows];
}

/** Each point's one-step forecast error, #N/A where the point is missing (statsmodels' NaN). */
export const residualCells = (errors: readonly (number | null)[]): CellValue[] => errors.map((error) => error ?? NA_ERROR);
