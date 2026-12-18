/**
 * The half-width of the normal posterior's interval where its t critical value is at or past the cap its quantile
 * search stops at: the critical value's log from the level through the far-tail asymptote, the scale's from each
 * shape's log, added before the one exponential. Pure.
 */

import { BRACKET_CAP } from "./doubling-bracket-math";
import { logFarQuantile } from "./student-reach-math";
import type { ScaleShapes } from "./normal-posterior-reach-math";

export const LOG_SEARCH_CAP = Math.log(BRACKET_CAP);
/** Wider than the far-tail log's rounding near the cap, so outside it the log alone tells which side of the cap t is. */
export const LOG_ROUNDING_MARGIN = 1e-11;
const HALF = 0.5;

/** ln t where P(|T| > t) = 1 − level at `df`: log1p keeps a tiny level's digits that 1 − level would round away. */
export const logFarCritical = (level: number, df: number): number => logFarQuantile(Math.log1p(-level), df);

/** ln √(β/(α·κ)), each shape's log apart, so a ratio or product past the doubles' range costs no digits. */
export const logPosteriorScale = ({ alpha, kappa, beta }: ScaleShapes): number => (Math.log(beta) - Math.log(alpha) - Math.log(kappa)) / 2;

/** The level, the search's rounded tail (1 − level)/2, and whether the search's own measure puts its root past the cap. */
export interface PosteriorLevel {
  level: number;
  tail: number;
  searchPastCap: () => boolean;
}

/** Whether the half-width takes the log route: where the log is past the cap by more than its rounding; within that
 *  rounding where the tail rounded to ½ and the search has no answer; and wherever the search itself answers the cap. */
export function isFarRoute(logCritical: number, { tail, searchPastCap }: PosteriorLevel): boolean {
  if (logCritical > LOG_SEARCH_CAP + LOG_ROUNDING_MARGIN) return true;
  if (tail === HALF) return logCritical >= LOG_SEARCH_CAP - LOG_ROUNDING_MARGIN;
  return searchPastCap();
}

/** The half-width where the log route is taken; null elsewhere, where the search answers it. NaN degrees of freedom
 *  (an infinite αn doubled) leave the decision to the search. */
export function farPosteriorReach(at: PosteriorLevel, shapes: ScaleShapes): number | null {
  const logCritical = logFarCritical(at.level, 2 * shapes.alpha);
  return isFarRoute(logCritical, at) ? Math.exp(logCritical + logPosteriorScale(shapes)) : null;
}
