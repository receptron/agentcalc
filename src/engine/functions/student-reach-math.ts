/**
 * A t critical value times a scale (a standard error, a standard deviation): the half-width of an interval. The
 * critical value of a tiny tail at few degrees of freedom can be past the largest double while the half-width is not,
 * or the scale 0, so the half-width does not go through the critical value as a double there. Pure.
 */

import { studentTwoTailQuantile, studentUpperQuantile } from "./distribution-math";
import { logBeta } from "./special-functions";

/** A t critical value as its quantile search answers it (NaN past the largest double), the log of the upper tail it
 *  stands for, and its degrees of freedom. */
export interface StudentCritical {
  value: number;
  logTail: number;
  df: number;
}

/** The critical value with P(|T| > t) = p. */
export const twoTailCritical = (p: number, df: number): StudentCritical => ({ value: studentTwoTailQuantile(p, df), logTail: Math.log(p) - Math.LN2, df });

/** The critical value with P(T > t) = q. */
export const upperCritical = (q: number, df: number): StudentCritical => ({ value: studentUpperQuantile(q, df), logTail: Math.log(q), df });

/** ln t where P(T > t) = e^logTail and t is past the largest double: there the tail is C·t^−ν, C = ν^((ν − 2)/2) / B(ν/2, ½),
 *  its next term smaller by ν / t². */
export const logFarQuantile = (logTail: number, df: number): number => (((df - 2) / 2) * Math.log(df) - logBeta(df / 2, 0.5) - logTail) / df;

/** The critical value times `scale`: the plain product where the critical value is a double, and from logs where it
 *  is past the largest double, which gives 0 for a zero scale and Infinity where the product is past it too. */
export function studentReach(critical: StudentCritical, scale: number): number {
  if (!Number.isNaN(critical.value)) return critical.value * scale;
  return Math.exp(logFarQuantile(critical.logTail, critical.df) + Math.log(scale));
}
