/**
 * SURVREG fits on standardised data: each covariate and the log time centred and scaled, so that neither their
 * offsets nor their units decide whether Newton settles or the information looks singular. These rules carry a
 * fit on that scale, φ = (β′, β′₀, log σ′), back to the data's: β_j = (s_y/s_j)·β′_j, β₀ = ȳ + s_y·β′₀ − Σ β_j·m_j,
 * log σ = log σ′ + log s_y. Standard errors are formed row by row, so that a huge slope error (a covariate
 * of tiny spread) does not overflow into the others, and medians are evaluated on the fitted scale, where a covariate far
 * from 0 does not cancel against the intercept. Pure.
 */

import type { Matrix } from "./matrix-math";

/** A column's centre and spread; a constant column keeps spread 1, so that it centres to 0s. */
export interface Standard {
  centre: number;
  spread: number;
}

/** A fit on the standardised scale: φ, its covariance, and the standards of the covariates and of the log time. */
export interface ScaledFit {
  phi: number[];
  covariance: Matrix;
  covariates: Standard[];
  time: Standard;
}

/** The standard that leaves a value as it is. */
export const UNSCALED: Standard = { centre: 0, spread: 1 };

const meanOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

export function standardOf(values: readonly number[]): Standard {
  const centre = meanOf(values);
  const spread = Math.sqrt(meanOf(values.map((value) => (value - centre) ** 2)));
  return { centre, spread: spread > 0 ? spread : 1 };
}

export const standardised = (value: number, { centre, spread }: Standard): number => (value - centre) / spread;

/** The coefficients on the data's scale: each covariate's, the intercept, then log σ. */
export function originalCoefficients({ phi, covariates, time }: ScaledFit): number[] {
  const slopes = covariates.map((standard, j) => ((phi[j] ?? 0) * time.spread) / standard.spread);
  const shifted = slopes.reduce((sum, slope, j) => sum + slope * (covariates[j]?.centre ?? 0), 0);
  const intercept = time.centre + time.spread * (phi[covariates.length] ?? 0) - shifted;
  return [...slopes, intercept, (phi[covariates.length + 1] ?? 0) + Math.log(time.spread)];
}

/** √(aᵀΣa). The intercept's weights are at most s_y/ε (a centre over a spread of the same column), so this does not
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

/** The log of the time at covariates x where the error law takes `quantile`, formed on the fitted scale. */
export function logTimeAt({ phi, covariates, time }: ScaledFit, x: readonly number[], quantile: number): number {
  const width = covariates.length;
  const predictor = x.reduce((sum, value, j) => sum + (phi[j] ?? 0) * standardised(value, covariates[j] ?? UNSCALED), 0);
  const scaled = predictor + (phi[width] ?? 0) + Math.exp(phi[width + 1] ?? 0) * quantile;
  return time.centre + time.spread * scaled;
}
