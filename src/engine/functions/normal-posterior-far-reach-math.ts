/**
 * The half-width of the normal posterior's interval where its t critical value is at or past the cap its quantile
 * search stops at: the critical value's log from the level through the far-tail asymptote, the scale's from each
 * shape's log, added before the one exponential. Pure.
 */

import { BRACKET_CAP } from "./doubling-bracket-math";
import { farCriticalDistance } from "./far-critical-distance-math";
import { logFarQuantile } from "./student-reach-math";
import type { ScaleShapes } from "./normal-posterior-reach-math";

export const LOG_SEARCH_CAP = Math.log(BRACKET_CAP);
/** Far wider than the double log's rounding, so outside it the double log alone tells which side of the cap t is. */
export const NEAR_CAP_WINDOW = 1e-9;
/** Wider than the pair-worked distance's error, which the double-held ln Γ rise sets. */
export const DISTANCE_ROUNDING = 5e-15;

/** ln t where P(|T| > t) = 1 − level at `df`: log1p keeps a tiny level's digits that 1 − level would round away. */
export const logFarCritical = (level: number, df: number): number => logFarQuantile(Math.log1p(-level), df);

/** ln √(β/(α·κ)), each shape's log apart, so a ratio or product past the doubles' range costs no digits. */
export const logPosteriorScale = ({ alpha, kappa, beta }: ScaleShapes): number => (Math.log(beta) - Math.log(alpha) - Math.log(kappa)) / 2;

/** Whether the exact level's t may be past the cap: by the double log away from it, and near it by the distance worked
 *  in pairs, within its rounding below, so that every t past the cap counts. */
export function isPastCap(level: number, df: number, logCritical: number): boolean {
  if (!(Math.abs(logCritical - LOG_SEARCH_CAP) <= NEAR_CAP_WINDOW)) return logCritical > LOG_SEARCH_CAP;
  return farCriticalDistance(level, df) >= -DISTANCE_ROUNDING;
}

/** The level, and whether the search's own measure, on its rounded tail (1 − level)/2, puts its root past the cap. */
export interface PosteriorLevel {
  level: number;
  searchPastCap: () => boolean;
}

/** The half-width where the log route is taken (t past the cap by the exact level, or the search answering its cap);
 *  null elsewhere, where the search answers it. NaN degrees of freedom (an infinite αn doubled) leave it to the search. */
export function farPosteriorReach({ level, searchPastCap }: PosteriorLevel, shapes: ScaleShapes): number | null {
  const df = 2 * shapes.alpha;
  const logCritical = logFarCritical(level, df);
  return isPastCap(level, df, logCritical) || searchPastCap() ? Math.exp(logCritical + logPosteriorScale(shapes)) : null;
}
