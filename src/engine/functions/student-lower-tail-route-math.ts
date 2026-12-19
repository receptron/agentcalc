/**
 * Which form Student's t CDF P(T ≤ t), t > 0, takes: 1 − P(T > t), or ½ + P(0 < T < t). For a tiny ν the upper
 * tail sits near ½, where its incomplete beta keeps only absolute digits and 1 − tail rounds a second time; the mass
 * between 0 and t keeps its relative ones there, so ½ + mass rounds once and lands within a unit.
 */

// Measured against mpmath: below it the mass stays small for every finite t and ½ + mass within a unit; nearer 1e-3 it is not.
export const CENTRAL_MASS_DF_BELOW = 1e-4;

/** Whether P(T ≤ t), t > 0, at ν is taken as ½ + P(0 < T < t). */
export const isCentralMassRoute = (df: number): boolean => df < CENTRAL_MASS_DF_BELOW;
