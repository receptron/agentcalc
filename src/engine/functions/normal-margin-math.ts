/**
 * The half-width of a confidence interval for a mean: a critical value times sd, over √n. Pure.
 */

import { normalUpperQuantile } from "./distribution-math";
import { normalQuantileOfLog } from "./log-normal-tail-math";

/** ln(alpha / 2) where the half rounded: the rounded half's log corrected by the half unit it lost (alpha − 2·half,
 *  exact), or ln alpha − ln 2 for the smallest double, whose half is 0. */
const logOfExactHalf = (alpha: number, half: number): number =>
  half === 0 ? Math.log(alpha) - Math.LN2 : Math.log(half) + Math.log1p((alpha - 2 * half) / (2 * half));

/** The z with P(Z > z) = alpha / 2, for 0 < alpha < 1; where halving a subnormal alpha rounds, from the exact half's log. */
export function upperHalfCritical(alpha: number): number {
  const half = alpha / 2;
  return half * 2 === alpha ? normalUpperQuantile(half) : -normalQuantileOfLog(logOfExactHalf(alpha, half));
}

/** reach(sd) / √size, and reach(sd / √size) only where reach(sd) overflows, so a finite margin is not lost to the
 *  product while an ordinary one keeps its rounding. */
export function marginOverSize(reach: (scale: number) => number, sd: number, size: number): number {
  const product = reach(sd);
  return Number.isFinite(product) ? product / Math.sqrt(size) : reach(sd / Math.sqrt(size));
}

/** CONFIDENCE.NORM's margin for alpha in (0, 1), sd > 0 and size ≥ 1. */
export const normalMargin = (alpha: number, sd: number, size: number): number => {
  const critical = upperHalfCritical(alpha);
  return marginOverSize((scale) => critical * scale, sd, size);
};
