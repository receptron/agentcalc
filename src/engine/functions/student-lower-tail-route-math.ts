/**
 * Which form Student's t lower tail P(T ≤ −t), t > 0, takes: 1 − P(T > t), or ½ + P(0 < T < t). For a tiny ν the
 * upper tail sits near ½, where its incomplete beta keeps only absolute digits and 1 − tail rounds a second time;
 * the mass between 0 and t is small there and keeps its relative ones, so ½ + mass rounds once.
 */

import { isCentralProbability } from "./central-normal-quantile-math";

// Measured against mpmath: below this ν the mass was never further from the rounded answer than 1 − tail; above it,
// where the mass's own incomplete beta grows, it sometimes was.
export const CENTRAL_MASS_DF_BELOW = 1e-3;

/** Whether P(T ≤ −t) is taken as ½ + P(0 < T < t), given the upper tail P(T > t) and ν. */
export const isCentralMassRoute = (upperTail: number, df: number): boolean => df < CENTRAL_MASS_DF_BELOW && isCentralProbability(upperTail);
