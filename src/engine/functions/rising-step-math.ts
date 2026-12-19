/**
 * A step along one coordinate, within a box, that raises a measured likelihood by more than both points' rounding:
 * along each coordinate in turn, sizes from 1 down by halves to 2⁻²⁰, each down then up, the first such step taken.
 * Each step's likelihood is first asked for alone; its rounding only where the value could be such a gain. Pure.
 */

import { couldBeTrustworthy, isTrustworthyGain, type MeasuredLikelihood } from "./likelihood-rounding-math";
import type { Box } from "./nelder-mead-math";

const LARGEST_STEP = 1;
const SMALLEST_STEP = 2 ** -20;
const SHRINK = 0.5;
const DIRECTIONS = [-1, 1];

const stepSizes = (size: number = LARGEST_STEP): number[] => (size < SMALLEST_STEP ? [] : [size, ...stepSizes(size * SHRINK)]);

/** x with coordinate i moved by `step` and clamped into the box; null where the clamp leaves it where it was. */
function moved(x: readonly number[], box: Box, i: number, step: number): number[] | null {
  const from = x[i] ?? 0;
  const to = Math.min(Math.max(from + step, box.lower[i] ?? -Infinity), box.upper[i] ?? Infinity);
  return to === from ? null : x.map((value, j) => (j === i ? to : value));
}

/** The likelihood at a point alone, and with its rounding. */
export interface Likelihoods {
  value: (x: readonly number[]) => number;
  measure: (x: readonly number[]) => MeasuredLikelihood | null;
}

/** The first coordinate step from x whose likelihood beats x's past rounding; null where none does. */
export function risingStep(x: readonly number[], box: Box, likelihoods: Likelihoods): number[] | null {
  const here = likelihoods.measure(x);
  const steps = x.flatMap((_value, i) => stepSizes().flatMap((size) => DIRECTIONS.map((sign) => ({ i, step: sign * size }))));
  return steps.reduce<number[] | null>((found, { i, step }) => {
    if (found !== null) return found;
    const next = moved(x, box, i, step);
    if (next === null || !couldBeTrustworthy(likelihoods.value(next), here)) return null;
    return isTrustworthyGain(likelihoods.measure(next), here) ? next : null;
  }, null);
}
