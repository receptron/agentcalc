/**
 * A t critical value times a scale (a standard error, a standard deviation): the half-width of an interval. The
 * critical value of a tiny tail at few degrees of freedom can be past the largest double while the half-width is not,
 * or the scale 0, so the half-width does not go through the critical value as a double there. Pure.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { studentTwoTailQuantile, studentUpperQuantile, twoTailShareFromLargest, upperShareFromLargest } from "./distribution-math";
import { isPolishedDf } from "./student-quantile-polish-math";
import { logGamma, stirlingCorrectionRiseOverB } from "./special-functions";
import { logGammaOnePlusOverB, logGammaRiseOverB, SMALL_SHAPE } from "./small-shape-past-turn-math";

/** A t critical value as its quantile search answers it (NaN past the largest double), the log of the two-sided tail
 *  P(|T| > t) it stands for, its degrees of freedom, and past the largest double the polish step toward it from there,
 *  as a share of it, where the search reads one. */
export interface StudentCritical {
  value: number;
  logTwoTail: number;
  df: number;
  shareFromLargest?: number;
}

/** The critical value with P(|T| > t) = p. */
export function twoTailCritical(p: number, df: number): StudentCritical {
  const value = studentTwoTailQuantile(p, df);
  return { value, logTwoTail: Math.log(p), df, shareFromLargest: Number.isNaN(value) ? twoTailShareFromLargest(p, df) : undefined };
}

/** The critical value with P(T > t) = q, for 0 < q ≤ ½: its two-sided tail is 2q, exact. */
export function upperCritical(q: number, df: number): StudentCritical {
  const value = studentUpperQuantile(q, df);
  return { value, logTwoTail: Math.log(2 * q), df, shareFromLargest: Number.isNaN(value) ? upperShareFromLargest(q, df) : undefined };
}

/** scale times the t with P(T ≤ t) = q, for 0 < q < 1 and scale > 0: the reach of the smaller tail, signed. From ½ up
 *  1 − q is exact. */
export const scaledStudentQuantile = (q: number, df: number, scale: number): number =>
  q > HALF ? studentReach(upperCritical(1 - q, df), scale) : -studentReach(upperCritical(q, df), scale);

const HALF = 0.5;

/** ln Γ(1 + b) / b, from its series where b is small enough for it and the ratio cancels nothing above. */
const logGammaOnePlusRatio = (b: number): number => (b <= SMALL_SHAPE ? logGammaOnePlusOverB(b) : logGamma(1 + b) / b);

/** ln t where P(|T| > t) = p and t is past the largest double: there the two-sided tail is C·t^−ν with
 *  C = 2ν^((ν − 2)/2) / B(ν/2, ½), twice the one tail's constant (2/π at ν = 1), its next term smaller by ν / t². With
 *  b = ν/2, ln C = (ν/2) ln ν − b·(ln Γ(1 + b) − ln Γ(½ + b) + ln Γ(½)) / b, so
 *  ln t = −ln p/ν + (ln ν + rise of ln Γ at ½ − ln Γ(1 + b)/b) / 2: no difference of large logs is divided by ν. */
export function logFarQuantile(logTwoTail: number, df: number): number {
  const b = df / 2;
  const shapeTerms = Math.log(df) + logGammaRiseOverB(0.5, b, stirlingCorrectionRiseOverB) - logGammaOnePlusRatio(b);
  return -logTwoTail / df + shapeTerms / 2;
}

/** The critical value times `scale`: 0 for a zero scale, the plain product where the critical value is a double, and
 *  from logs where it is past the largest double (Infinity where the product is past it too). */
export function studentReach(critical: StudentCritical, scale: number): number {
  if (scale === 0) return 0;
  if (!Number.isNaN(critical.value)) return critical.value * scale;
  // A polished search's verdict that the critical value is past the largest double holds for any scale of at least 1.
  if (scale >= 1 && isPolishedDf(critical.df)) return Number.POSITIVE_INFINITY;
  const nearLargest = reachNearLargest(critical.shareFromLargest, scale);
  if (nearLargest !== undefined) return nearLargest;
  // Infinity past the largest double even where a center would bring an end back; near it, rounding may decide.
  const far = Math.exp(logFarQuantile(critical.logTwoTail, critical.df) + Math.log(scale));
  return critical.shareFromLargest === undefined ? far : Math.max(far, reachAtNearLimit(scale));
}

// Within this share of the largest double one polish step places the root far past a double's digits, where the log
// of the far quantile places it only to its own rounding.
const NEAR_LARGEST_SHARE = 2 ** -30;

/** scale times the largest double moved by `share` of it. */
const movedFromLargest = (share: number, scale: number): number => {
  const base = Number.MAX_VALUE * scale;
  return base + base * share;
};

/** scale times a root just past the largest double, from the polish step there; undefined farther out. */
const reachNearLargest = (share: number | undefined, scale: number): number | undefined =>
  share !== undefined && Math.abs(share) <= NEAR_LARGEST_SHARE ? movedFromLargest(share, scale) : undefined;

/** The reach at the polish step's limit: a root farther out reaches at least this, which the logarithm, placing the
 *  root only to its own rounding, can fall below. */
const reachAtNearLimit = (scale: number): number => movedFromLargest(NEAR_LARGEST_SHARE, scale);

/** An interval's ends, center ∓ reach, each through `cell`; both #NUM! where the reach is past the largest double. */
export const endsAround = (center: number, reach: number, cell: (end: number) => CellValue): CellValue[] =>
  reach === Number.POSITIVE_INFINITY ? [NUM_ERROR, NUM_ERROR] : [cell(center - reach), cell(center + reach)];
