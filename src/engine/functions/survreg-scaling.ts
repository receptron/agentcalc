/**
 * SURVREG fits on a standardised scale, so that neither the data's offsets nor their units decide whether Newton
 * settles or the information looks singular:
 * - each covariate centred and scaled (x′ = (x − m)/s, the moments formed in ratios so that they neither overflow
 *   nor underflow);
 * - the log times taken relative to one duration (log1p of the ratio less 1, so that durations far from 1 keep
 *   their differences), less their least-squares line on x′, and scaled by the spread of what is left (r). Taking
 *   out the line leaves the log time uncorrelated with the covariates, so a strong effect does not tie the scale to
 *   the slopes in the information.
 * These rules carry a fit on that scale, φ = (β′, β′₀, log σ′), back to the data's: each covariate's effect on the
 * log time per x′ is r·β′_j + γ_j (γ the line's slope), its coefficient that over s_j, the intercept
 * ȳ + r·β′₀ − Σ β_j·m_j, and log σ = log σ′ + log r. Standard errors are formed row by row (the line is fixed, so
 * it adds none), and medians on the fitted scale, where a covariate far from 0 does not cancel against the
 * intercept. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { inverse, type Matrix } from "./matrix-math";

/** A column's centre and spread; a constant column keeps spread 1, so that it centres to 0s. */
export interface Standard {
  centre: number;
  spread: number;
}

/** The fitted scale: the covariates' standards, the log time's (its centre on the data's log scale), and the
 *  least-squares line taken out of the log times, per standardised covariate. */
export interface Scale {
  covariates: Standard[];
  time: Standard;
  trend: number[];
}

/** A fit on the standardised scale: φ and its covariance, with the scale it was fitted on. */
export interface ScaledFit extends Scale {
  phi: number[];
  covariance: Matrix;
}

/** The standard that leaves a value as it is. */
export const UNSCALED: Standard = { centre: 0, spread: 1 };

const meanOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const largestOf = (values: readonly number[]): number => values.reduce((top, value) => Math.max(top, Math.abs(value)), 0);

/** √(mean of squares), the values divided by the largest first so that the squares neither overflow nor underflow. */
function rootMeanSquare(values: readonly number[]): number {
  const largest = largestOf(values);
  return largest === 0 ? 0 : largest * Math.sqrt(meanOf(values.map((value) => (value / largest) ** 2)));
}

export function standardOf(values: readonly number[]): Standard {
  const largest = largestOf(values);
  const centre = largest === 0 ? 0 : largest * meanOf(values.map((value) => value / largest));
  const spread = rootMeanSquare(values.map((value) => value - centre));
  return { centre, spread: spread > 0 ? spread : 1 };
}

export const standardised = (value: number, { centre, spread }: Standard): number => (value - centre) / spread;

/** Each duration's log relative to the first, and that first's log: log(t/t₀) as log1p((t − t₀)/t₀), whose
 *  argument is exact where t is near t₀. */
export function relativeLogs(durations: readonly number[]): { logs: number[]; reference: number } {
  const first = durations[0] ?? 1;
  return { logs: durations.map((duration) => Math.log1p((duration - first) / first)), reference: Math.log(first) };
}

/** The least-squares slopes of y on the standardised, centred columns; #NUM! where the columns are collinear. */
export function trendOf(columns: readonly (readonly number[])[], y: readonly number[]): number[] | SpreadsheetError {
  if (columns.length === 0) return [];
  const gram = columns.map((left) => columns.map((right) => left.reduce((sum, value, i) => sum + value * (right[i] ?? 0), 0)));
  const covariance = inverse(gram);
  if (isSpreadsheetErrorValue(covariance)) return covariance;
  const moments = columns.map((column) => column.reduce((sum, value, i) => sum + value * (y[i] ?? 0), 0));
  return covariance.map((row) => row.reduce((sum, value, h) => sum + value * (moments[h] ?? 0), 0));
}

/** Each covariate's effect on the log time per standardised unit: r·β′_j + γ_j. */
const effectsOf = ({ phi, covariates, time, trend }: ScaledFit): number[] => covariates.map((_, j) => time.spread * (phi[j] ?? 0) + (trend[j] ?? 0));

/** The coefficients on the data's scale: each covariate's, the intercept, then log σ. */
export function originalCoefficients(fit: ScaledFit): number[] {
  const { phi, covariates, time } = fit;
  const slopes = effectsOf(fit).map((effect, j) => effect / (covariates[j]?.spread ?? 1));
  const shifted = slopes.reduce((sum, slope, j) => sum + slope * (covariates[j]?.centre ?? 0), 0);
  const intercept = time.centre + time.spread * (phi[covariates.length] ?? 0) - shifted;
  return [...slopes, intercept, (phi[covariates.length + 1] ?? 0) + Math.log(time.spread)];
}

/** √(aᵀΣa). The intercept's weights are at most r/ε (a centre over a spread of the same column), so this does not
 *  overflow where the error does not. */
function linearError(weights: readonly number[], covariance: Matrix): number {
  return Math.sqrt(weights.reduce((sum, a, j) => sum + a * (covariance[j] ?? []).reduce((part, value, h) => part + value * (weights[h] ?? 0), 0), 0));
}

/** The standard errors of the coefficients on the data's scale, in originalCoefficients' order. */
export function originalErrors({ phi, covariance, covariates, time }: ScaledFit): number[] {
  const width = covariates.length;
  const slopeErrors = covariates.map((standard, j) => (time.spread / standard.spread) * Math.sqrt(covariance[j]?.[j] ?? Number.NaN));
  const interceptWeights = phi.map((_, j) => {
    if (j === width) return time.spread;
    const standard = covariates[j];
    return standard ? (-time.spread * standard.centre) / standard.spread : 0;
  });
  return [...slopeErrors, linearError(interceptWeights, covariance), Math.sqrt(covariance[width + 1]?.[width + 1] ?? Number.NaN)];
}

/** The log of the time at covariates x where the error law takes `quantile`, formed on the fitted scale; a
 *  covariate with no effect adds nothing, however far it lies. */
export function logTimeAt(fit: ScaledFit, x: readonly number[], quantile: number): number {
  const { phi, covariates, time } = fit;
  const width = covariates.length;
  const effects = effectsOf(fit);
  const predictor = x.reduce((sum, value, j) => {
    const effect = effects[j] ?? 0;
    return effect === 0 ? sum : sum + effect * standardised(value, covariates[j] ?? UNSCALED);
  }, 0);
  return time.centre + predictor + time.spread * ((phi[width] ?? 0) + Math.exp(phi[width + 1] ?? 0) * quantile);
}
