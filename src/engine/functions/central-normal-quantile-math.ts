/**
 * The standard normal quantile in the middle of the distribution, as √2·erfinv(2p − 1). There 2p − 1 is
 * exact and erf keeps its relative digits near zero, where Newton steps on Φ(z) − p cannot resolve a z
 * smaller than Φ's own rounding near ½.
 */

import { erfinv } from "./error-function-extras-math";

// erfinv's central branch covers |2p − 1| ≤ ½; 2p − 1 is exact from p = ¼ up.
const CENTRAL_FROM = 0.25;
const CENTRAL_TO = 0.75;

export const isCentralProbability = (p: number): boolean => p >= CENTRAL_FROM && p <= CENTRAL_TO;

/** The z with P(Z ≤ z) = p, for ¼ ≤ p ≤ ¾. */
export const centralNormalQuantile = (p: number): number => Math.SQRT2 * erfinv(2 * p - 1);
