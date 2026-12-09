/**
 * Clamps for quantities whose exact value an identity bounds (a share of a whole, a correlation): the
 * floating-point formula can round them an ulp past the bound, which no exact value reaches. NaN stays
 * NaN, so an undefined answer is not turned into a bound.
 */

/** A share within [0, 1]: r², V², part over whole. */
export const withinUnitInterval = (share: number): number => Math.min(1, Math.max(0, share));

/** A coefficient within [−1, 1]: Pearson's r. */
export const withinSignedUnitInterval = (coefficient: number): number => Math.min(1, Math.max(-1, coefficient));
