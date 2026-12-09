// An identity bounds each of these quantities, but the formula computing it can round an ulp past the
// bound. NaN stays NaN so that an undefined answer is not reported as a bound.

export const withinUnitInterval = (share: number): number => Math.min(1, Math.max(0, share));

export const withinSignedUnitInterval = (coefficient: number): number => Math.min(1, Math.max(-1, coefficient));
