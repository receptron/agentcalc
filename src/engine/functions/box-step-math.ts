/**
 * L-BFGS-B's search line inside a box: the direction from x to the step's point projected into the box, so the
 * whole step of 1 lands on the bounds it reaches and every shorter step stays inside. Pure.
 */

import { dot } from "./linear-algebra-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";
import type { Box } from "./nelder-mead-math";

export const clampedIntoBox = (x: readonly number[], box: Box): number[] =>
  x.map((value, i) => Math.min(Math.max(value, box.lower[i] ?? -Infinity), box.upper[i] ?? Infinity));

/** The largest t ≥ 0, at most `cap`, keeping x + t·d inside the box. */
export function largestFeasibleStep(x: readonly number[], d: readonly number[], box: Box, cap: number): number {
  return d.reduce((largest, change, i) => {
    if (change === 0) return largest;
    const room = change < 0 ? (box.lower[i] ?? -Infinity) - (x[i] ?? 0) : (box.upper[i] ?? Infinity) - (x[i] ?? 0);
    return Math.min(largest, Math.max(0, room / change));
  }, cap);
}

// scipy's `big`, the largest step on a line no bound limits.
const UNBOUNDED_STEP = 1e10;
const WHOLE_STEP = 1;

const hasBound = (box: Box, i: number): boolean => Number.isFinite(box.lower[i] ?? Infinity) || Number.isFinite(box.upper[i] ?? Infinity);
const hasBothBounds = (box: Box, i: number): boolean => Number.isFinite(box.lower[i] ?? Infinity) && Number.isFinite(box.upper[i] ?? Infinity);

/** 1 / |d| as lnsrlb takes it, 1 / √(d·d), where d·d is a positive double; otherwise from d shifted so its largest
 *  entry is in [1, 2), the shift then undone on the reciprocal, so neither the square nor the length overflows. */
function reciprocalLength(d: readonly number[]): number {
  const squared = dot(d, d);
  if (squared > 0 && Number.isFinite(squared)) return WHOLE_STEP / Math.sqrt(squared);
  const exponent = scaleExponent(d);
  const unit = d.map((value) => timesPowerOfTwo(value, -exponent));
  return timesPowerOfTwo(WHOLE_STEP / Math.sqrt(dot(unit, unit)), -exponent);
}

/** lnsrlb's first trial step and largest step along d from x: on the first iteration the largest is 1 if any
 *  coordinate is bounded, and the first step 1 / |d| unless every coordinate is bounded on both sides; after it,
 *  a step of 1 and the step to the nearest bound, at least 1 since x + d lies in the box but for rounding. */
export function lineStepRange(x: readonly number[], d: readonly number[], box: Box, firstIteration: boolean): { first: number; largest: number } {
  const constrained = d.some((_value, i) => hasBound(box, i));
  if (!firstIteration) return { first: WHOLE_STEP, largest: Math.max(WHOLE_STEP, largestFeasibleStep(x, d, box, UNBOUNDED_STEP)) };
  const largest = constrained ? WHOLE_STEP : UNBOUNDED_STEP;
  const boxed = d.every((_value, i) => hasBothBounds(box, i));
  return { first: boxed ? WHOLE_STEP : Math.min(reciprocalLength(d), largest), largest };
}

/** A search line: its direction d, and the point a whole step reaches, kept as computed because x + d can round
 *  away from it when x is far larger than the bound it reaches. */
export interface BoxedLine {
  direction: number[];
  endpoint: number[];
}

/** L-BFGS-B 3.0's line for the step p from x: to P(x + p) while that still descends, else p cut short at the first
 *  bound it meets; null when neither descends. */
export function boxedLine(x: readonly number[], gradient: readonly number[], p: readonly number[], box: Box): BoxedLine | null {
  const reached = clampedIntoBox(
    x.map((value, i) => value + (p[i] ?? 0)),
    box,
  );
  const projected = reached.map((value, i) => value - (x[i] ?? 0));
  if (dot(gradient, projected) < 0) return { direction: projected, endpoint: reached };
  const share = largestFeasibleStep(x, p, box, 1);
  const truncated = p.map((value) => value * share);
  if (!(dot(gradient, truncated) < 0)) return null;
  return {
    direction: truncated,
    endpoint: clampedIntoBox(
      x.map((value, i) => value + (truncated[i] ?? 0)),
      box,
    ),
  };
}

/** boxedLine's direction alone. */
export const boxedDirection = (x: readonly number[], gradient: readonly number[], p: readonly number[], box: Box): number[] | null =>
  boxedLine(x, gradient, p, box)?.direction ?? null;
