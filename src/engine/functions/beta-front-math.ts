/**
 * The incomplete beta's front x^a (1 − x)^b / B(a, b) for two large shapes, in TOMS 708's BRCOMP form:
 *   ln front = ½ ln(a b / (2π (a + b))) − a·(t − ln(1 + t)) − b·(s − ln(1 + s)) − (δ(a) + δ(b) − δ(a + b)),
 * with λ = a − (a + b) x, t = −λ / a and s = λ / b. Formed directly, a ln x + b ln(1 − x) − ln B(a, b) keeps only a few
 * ulps of its largest term, which for a large shape and an x near the mean is far larger than the front; each
 * deviance term here is non-negative, so the sum keeps a few ulps of itself instead.
 */

import { log1pmx } from "./log1pmx";

// Stirling's remainder δ is taken by its series, which holds from 10.
const STIRLING_FRONT_FROM = 10;
// TOMS 708's switch: past this |t|, ln(1 + t) comes from ln x itself, since 1 + t formed from λ has lost its digits.
const DIRECT_LOG_FROM = 0.6;
const HALF = 0.5;
const LN_TWO_PI = Math.log(2 * Math.PI);

export interface StirlingFrontInputs {
  logX: number;
  logComplement: number;
  a: number;
  b: number;
  // a − (a + b) x, formed exactly
  lambda: number;
  // δ(a) + δ(b) − δ(a + b)
  remainders: number;
}

/** ln of the front, and the terms it was summed from, whose rounding it carries. */
export interface BetaFront {
  log: number;
  parts: readonly number[];
}

/** Whether the front is taken in the deviance form: both shapes where Stirling's remainder holds. */
export const takesStirlingFront = (a: number, b: number): boolean => Math.min(a, b) >= STIRLING_FRONT_FROM;

/** t − ln(1 + t), given ln(1 + t) formed from the logarithm the caller holds. */
function deviance(t: number, logOnePlus: number): number {
  // λ reads only one of x and 1 − x, so a NaN in the other logarithm is carried through it.
  return Math.abs(t) > DIRECT_LOG_FROM || Number.isNaN(logOnePlus) ? t - logOnePlus : -log1pmx(t);
}

/** ln(x^a (1 − x)^b / B(a, b)) by the deviance form; 1 + t = (a + b) x / a and 1 + s = (a + b)(1 − x) / b. */
export function stirlingLogFront({ logX, logComplement, a, b, lambda, remainders }: StirlingFrontInputs): BetaFront {
  const fromX = deviance(-lambda / a, logX + Math.log1p(b / a));
  const fromComplement = deviance(lambda / b, logComplement + Math.log1p(a / b));
  const parts = [HALF * (Math.log(b / (1 + b / a)) - LN_TWO_PI), -a * fromX, -b * fromComplement, -remainders];
  return { log: parts.reduce((sum, part) => sum + part, 0), parts };
}
