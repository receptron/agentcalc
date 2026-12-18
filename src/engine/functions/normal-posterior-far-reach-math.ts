/**
 * The half-width of the normal posterior's interval where its t critical value is at or past the cap its quantile
 * search stops at: the critical value's log from the level through the far-tail asymptote, the scale's from each
 * shape's log, added before the one exponential. Pure.
 */

import { logFarQuantile } from "./student-reach-math";
import type { ScaleShapes } from "./normal-posterior-reach-math";

/** The capped search stops doubling at the first power of two not below half the largest double. */
const LOG_SEARCH_CAP = Math.log(Number.MAX_VALUE / 2);

/** ln t where P(|T| > t) = 1 − level at `df`: log1p keeps a tiny level's digits that 1 − level would round away. */
export const logFarCritical = (level: number, df: number): number => logFarQuantile(Math.log1p(-level), df);

/** ln √(β/(α·κ)), each shape's log apart, so a ratio or product past the doubles' range costs no digits. */
export const logPosteriorScale = ({ alpha, kappa, beta }: ScaleShapes): number => (Math.log(beta) - Math.log(alpha) - Math.log(kappa)) / 2;

/** The half-width at `level` where the critical value, decided from the level, is at or past the search's cap; null
 *  elsewhere, where the search answers it. NaN degrees of freedom (an infinite αn doubled) are not past it. */
export function farPosteriorReach(level: number, shapes: ScaleShapes): number | null {
  const logCritical = logFarCritical(level, 2 * shapes.alpha);
  return logCritical >= LOG_SEARCH_CAP ? Math.exp(logCritical + logPosteriorScale(shapes)) : null;
}
