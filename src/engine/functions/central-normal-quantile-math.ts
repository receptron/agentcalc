/**
 * The standard normal quantile in the middle of the distribution, as √2·erfinv(2p − 1). There 2p − 1 is
 * exact and erf keeps its relative digits near zero, where Newton steps on Φ(z) − p cannot resolve a z
 * smaller than Φ's own rounding near ½.
 */

import { erfinv } from "./error-function-extras-math";

// erfinv's central branch covers |2p − 1| ≤ ½; 2p − 1 is exact from p = ¼ up.
const CENTRAL_FROM = 0.25;
const CENTRAL_TO = 0.75;
const CENTRAL_LOG_FROM = Math.log(CENTRAL_FROM);
const CENTRAL_LOG_TO = Math.log(CENTRAL_TO);
// ln 2 − Math.LN2, so that y + ln 2 keeps the digits that e^y − ½ is made of.
const LN2_LOW = 2.3190468138462996e-17;

export const isCentralProbability = (p: number): boolean => p >= CENTRAL_FROM && p <= CENTRAL_TO;

/** The z with P(Z ≤ z) = p, for ¼ ≤ p ≤ ¾. */
export const centralNormalQuantile = (p: number): number => Math.SQRT2 * erfinv(2 * p - 1);

export const isCentralLogProbability = (y: number): boolean => y >= CENTRAL_LOG_FROM && y <= CENTRAL_LOG_TO;

/** The z with ln P(Z ≤ z) = y, for ln ¼ ≤ y ≤ ln ¾: 2e^y − 1 = expm1(y + ln 2), without rounding e^y first. */
export const centralNormalQuantileOfLog = (y: number): number => Math.SQRT2 * erfinv(Math.expm1(y + Math.LN2 + LN2_LOW));
