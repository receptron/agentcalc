/**
 * Which form Student's t CDF P(T ≤ t), t > 0, takes: 1 − P(T > t), or ½ + P(0 < T < t). For a tiny ν the upper
 * tail sits near ½, where its incomplete beta keeps only absolute digits and 1 − tail rounds a second time; the mass
 * between 0 and t keeps its relative ones there, so ½ + mass rounds once and lands within a unit.
 */

// Below this ν the tail at the largest double stays above ¼, so the mass's incomplete beta keeps its digits for every t.
export const CENTRAL_MASS_DF_BELOW = 9e-4;

/** Whether P(T ≤ t), t > 0, at ν is taken as ½ + P(0 < T < t). */
export const isCentralMassRoute = (df: number): boolean => df < CENTRAL_MASS_DF_BELOW;
