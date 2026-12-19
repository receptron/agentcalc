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
/** The pair-worked distance's error, measured against mpmath across the window, times two hundred: within it of the
 *  cap its sign is not trusted, and t is the cap to far below a double's precision. */
export const DISTANCE_AMBIGUITY = 1e-22;

/** ln t where P(|T| > t) = 1 − level at `df`: log1p keeps a tiny level's digits that 1 − level would round away. */
export const logFarCritical = (level: number, df: number): number => logFarQuantile(Math.log1p(-level), df);

/** ln √(β/(α·κ)), each shape's log apart, so a ratio or product past the doubles' range costs no digits. */
export const logPosteriorScale = ({ alpha, kappa, beta }: ScaleShapes): number => (Math.log(beta) - Math.log(alpha) - Math.log(kappa)) / 2;

/** The side a pair-worked distance ln(t/cap) puts t on: its sign beyond DISTANCE_AMBIGUITY, 0 within it or for NaN. */
export const sideOfDistance = (distance: number): number => (Math.abs(distance) > DISTANCE_AMBIGUITY ? Math.sign(distance) : 0);

/** Which side of the cap the exact level's t is on, 1 past it and −1 below it: by the double log away from the cap, and
 *  near it by the distance worked in pairs; 0 where that distance is within its error of the cap, or not worked. */
export function sideOfCap(level: number, df: number, logCritical: number): number {
  if (!(Math.abs(logCritical - LOG_SEARCH_CAP) <= NEAR_CAP_WINDOW)) return logCritical > LOG_SEARCH_CAP ? 1 : -1;
  return sideOfDistance(farCriticalDistance(level, df));
}

/** The level, and whether the search's own measure, on its rounded tail (1 − level)/2, puts its root past the cap. */
export interface PosteriorLevel {
  level: number;
  searchPastCap: () => boolean;
}

/** Whether the log route answers: past the cap, or below it where the search would answer its cap; and where the side
 *  is undecided, since t is then the cap within the log route's rounding, while the search's rounded tail may be ½. */
export const takesLogRoute = (side: number, searchPastCap: () => boolean): boolean => side >= 0 || searchPastCap();

/** The half-width where the log route is taken: t past the cap by the exact level, within DISTANCE_AMBIGUITY of it on
 *  either side, or below it with the search answering its cap. null elsewhere, where the search answers it, bit for bit.
 *  An αn whose double is infinite has a NaN log, which leaves it to the search too. */
export function farPosteriorReach({ level, searchPastCap }: PosteriorLevel, shapes: ScaleShapes): number | null {
  const df = 2 * shapes.alpha;
  const logCritical = logFarCritical(level, df);
  return takesLogRoute(sideOfCap(level, df, logCritical), searchPastCap) ? Math.exp(logCritical + logPosteriorScale(shapes)) : null;
}
