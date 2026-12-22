/**
 * Which form Student's t CDF P(T ≤ t), t > 0, takes below the large-ν approximation: ½ + P(0 < T < t), or from this
 * bound up the paired series of student-cdf-pair-math.ts. For a tiny ν the upper tail sits near ½, where its incomplete
 * beta keeps only absolute digits and 1 − tail rounds a second time; the mass between 0 and t keeps its relative ones
 * there, so ½ + mass rounds once and lands within a unit.
 */

// Measured against mpmath over generated t: below it the mass stayed within a unit of ½ + mass, so the sum lands within a
// unit; above, near t ≈ √ν, the mass's own incomplete beta passes a unit, and the paired series takes over.
export const CENTRAL_MASS_DF_BELOW = 0.03;

/** Whether P(T ≤ t), t > 0, at ν is taken as ½ + P(0 < T < t). */
export const isCentralMassRoute = (df: number): boolean => df < CENTRAL_MASS_DF_BELOW;
