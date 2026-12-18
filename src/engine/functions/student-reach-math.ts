/**
 * A t critical value times a scale (a standard error, a standard deviation): the half-width of an interval. The
 * critical value of a tiny tail at few degrees of freedom can be past the largest double while the half-width is not,
 * or the scale 0, so the half-width does not go through the critical value as a double there. Pure.
 */

import { studentTwoTailQuantile, studentUpperQuantile } from "./distribution-math";
import { logGamma, stirlingCorrectionRiseOverB } from "./special-functions";
import { logGammaOnePlusOverB, logGammaRiseOverB, SMALL_SHAPE } from "./small-shape-past-turn-math";

/** A t critical value as its quantile search answers it (NaN past the largest double), ln(2q) for the upper tail q it
 *  stands for, and its degrees of freedom. */
export interface StudentCritical {
  value: number;
  logDoubledTail: number;
  df: number;
}

/** The critical value with P(|T| > t) = p, so 2q is p itself. */
export const twoTailCritical = (p: number, df: number): StudentCritical => ({ value: studentTwoTailQuantile(p, df), logDoubledTail: Math.log(p), df });

/** The critical value with P(T > t) = q. A caller that derives q from a level passes ln(2q) taken from the level itself:
 *  the far quantile divides it by ν, which magnifies the rounding of q = (1 − level)/2. */
export const upperCritical = (q: number, df: number, logDoubledTail = Math.log(2 * q)): StudentCritical => ({
  value: studentUpperQuantile(q, df),
  logDoubledTail,
  df,
});

/** ln Γ(1 + b) / b, from its series where b is small enough for it and the ratio cancels nothing above. */
const logGammaOnePlusRatio = (b: number): number => (b <= SMALL_SHAPE ? logGammaOnePlusOverB(b) : logGamma(1 + b) / b);

/** ln t where P(T > t) = q and t is past the largest double: there the tail is C·t^−ν, C = ν^((ν − 2)/2) / B(ν/2, ½), its
 *  next term smaller by ν / t². With b = ν/2, ln C = (ν/2) ln ν − ln 2 − b·(ln Γ(1 + b) − ln Γ(½ + b) + ln Γ(½)) / b, so
 *  ln t = −ln(2q)/ν + (ln ν + rise of ln Γ at ½ − ln Γ(1 + b)/b) / 2: no difference of large logs is divided by ν. */
export function logFarQuantile(logDoubledTail: number, df: number): number {
  const b = df / 2;
  const shapeTerms = Math.log(df) + logGammaRiseOverB(0.5, b, stirlingCorrectionRiseOverB) - logGammaOnePlusRatio(b);
  return -logDoubledTail / df + shapeTerms / 2;
}

/** The critical value times `scale`: 0 for a zero scale, the plain product where the critical value is a double, and
 *  from logs where it is past the largest double (Infinity where the product is past it too). */
export function studentReach(critical: StudentCritical, scale: number): number {
  if (scale === 0) return 0;
  if (!Number.isNaN(critical.value)) return critical.value * scale;
  return Math.exp(logFarQuantile(critical.logDoubledTail, critical.df) + Math.log(scale));
}
