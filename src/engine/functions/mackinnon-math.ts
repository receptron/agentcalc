/**
 * The Dickey-Fuller statistic's approximate p value and critical values for one series (N = 1), from
 * MacKinnon's response surfaces as statsmodels' `mackinnonp` and `mackinnoncrit` hold them: the p
 * value from MacKinnon (1994), "Approximate Asymptotic Distribution Functions for Unit-Root and
 * Cointegration Tests", and the critical values from MacKinnon (2010), "Critical Values for
 * Cointegration Tests" (the no-constant case from his 1996 paper, which 2010 did not update).
 * Each coefficient is written as the paper prints it and scaled as statsmodels scales it, so the
 * arithmetic is the same.
 */

import { normalCdf } from "./distribution-math";
import { polynomial } from "./hypothesis-tests-math";

/** The deterministic terms of the test regression: a constant ("c"), a constant and a linear trend
 *  ("ct"), and a quadratic one too ("ctt"), or none ("n"). */
export type AdfRegression = "c" | "ct" | "ctt" | "n";

export interface PValueSurface {
  /** Below `min` the p value is 0, above `max` 1. */
  min: number;
  max: number;
  /** At or below `star` the small-p polynomial applies, above it the large-p one. */
  star: number;
  small: number[];
  large: number[];
}

const SMALL_SCALING = [1, 1, 1e-2];
const LARGE_SCALING = [1, 1e-1, 1e-1, 1e-2];
const scaled = (coefficients: number[], scaling: number[]): number[] => coefficients.map((coefficient, index) => coefficient * (scaling[index] ?? 1));

export const surface = (min: number, max: number, star: number, small: number[], large: number[]): PValueSurface => ({
  min,
  max,
  star,
  small: scaled(small, SMALL_SCALING),
  large: scaled(large, LARGE_SCALING),
});

const P_VALUE_SURFACES: Readonly<Record<AdfRegression, PValueSurface>> = {
  n: surface(-19.04, Number.POSITIVE_INFINITY, -1.04, [0.6344, 1.2378, 3.2496], [0.4797, 9.3557, -0.6999, 3.3066]),
  c: surface(-18.83, 2.74, -1.61, [2.1659, 1.4412, 3.8269], [1.7339, 9.3202, -1.2745, -1.0368]),
  ct: surface(-16.18, 0.7, -2.89, [3.2512, 1.6047, 4.9588], [2.5261, 6.1654, -3.7956, -6.0285]),
  ctt: surface(-17.17, 0.54, -3.21, [4.0003, 1.658, 4.8288], [3.0778, 4.9529, -4.1477, -5.9359]),
};

/** For the 1%, 5% and 10% levels, β∞, β₁, β₂ and β₃ of β∞ + β₁/T + β₂/T² + β₃/T³. */
const CRITICAL_SURFACES: Readonly<Record<AdfRegression, number[][]>> = {
  n: [
    [-2.56574, -2.2358, -3.627, 0],
    [-1.941, -0.2686, -3.365, 31.223],
    [-1.61682, 0.2656, -2.714, 25.364],
  ],
  c: [
    [-3.43035, -6.5393, -16.786, -79.433],
    [-2.86154, -2.8903, -4.234, -40.04],
    [-2.56677, -1.5384, -2.809, 0],
  ],
  ct: [
    [-3.95877, -9.0531, -28.428, -134.155],
    [-3.41049, -4.3904, -9.036, -45.374],
    [-3.12705, -2.5856, -3.925, -22.38],
  ],
  ctt: [
    [-4.37113, -11.5882, -35.819, -334.047],
    [-3.83239, -5.9057, -12.49, -118.284],
    [-3.55326, -3.6596, -5.293, -63.559],
  ],
};

/** The approximate p value of a Dickey-Fuller statistic: Φ of a polynomial in it, 0 or 1 past the
 *  ends of MacKinnon's surface. */
export const mackinnonProbability = (statistic: number, regression: AdfRegression): number => probabilityOn(P_VALUE_SURFACES[regression], statistic);

/** Φ of the surface's polynomial in the statistic, 0 or 1 past its ends. */
export function probabilityOn({ min, max, star, small, large }: PValueSurface, statistic: number): number {
  if (statistic > max) return 1;
  if (statistic < min) return 0;
  return normalCdf(polynomial(statistic <= star ? small : large, statistic));
}

/** The 1%, 5% and 10% critical values for a regression over `observations` rows. */
export const mackinnonCriticalValues = (regression: AdfRegression, observations: number): number[] =>
  CRITICAL_SURFACES[regression].map((coefficients) => polynomial(coefficients, 1 / observations));
