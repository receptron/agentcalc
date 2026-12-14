/**
 * L-BFGS-B's search line inside a box: the direction from x to the step's point projected into the box, so the
 * whole step of 1 lands on the bounds it reaches and every shorter step stays inside. Pure.
 */

import { dot } from "./linear-algebra-math";
import type { Box } from "./nelder-mead-math";

export const clampedIntoBox = (x: readonly number[], box: Box): number[] =>
  x.map((value, i) => Math.min(Math.max(value, box.lower[i] ?? value), box.upper[i] ?? value));

/** The largest t ≥ 0, at most `cap`, keeping x + t·d inside the box. */
export function largestFeasibleStep(x: readonly number[], d: readonly number[], box: Box, cap: number): number {
  return d.reduce((largest, change, i) => {
    if (change === 0) return largest;
    const room = change < 0 ? (box.lower[i] ?? -Infinity) - (x[i] ?? 0) : (box.upper[i] ?? Infinity) - (x[i] ?? 0);
    return Math.min(largest, Math.max(0, room / change));
  }, cap);
}

/** L-BFGS-B 3.0's direction for the step p from x: P(x + p) − x while it still descends, else p cut short at the
 *  first bound it meets; null when neither descends. */
export function boxedDirection(x: readonly number[], gradient: readonly number[], p: readonly number[], box: Box): number[] | null {
  const reached = clampedIntoBox(
    x.map((value, i) => value + (p[i] ?? 0)),
    box,
  );
  const projected = reached.map((value, i) => value - (x[i] ?? 0));
  if (dot(gradient, projected) < 0) return projected;
  const share = largestFeasibleStep(x, p, box, 1);
  const truncated = p.map((value) => value * share);
  return dot(gradient, truncated) < 0 ? truncated : null;
}
