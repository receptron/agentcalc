/** When an SLSQP step is too short for the differenced gradients to say anything about curvature. Pure. */

import { SCIPY_STEP } from "./forward-difference-math";

// Units of f's rounding that the two forward differences behind y can stack, each f taken to its last place.
const ROUNDING_UNITS = 4;

/** One end of the step: f there, and the difference step each coordinate's slope was taken over (0 where fixed). */
export interface DifferencedEnd {
  value: number;
  steps: readonly number[];
}

/** f's rounding over coordinate k's difference step at both ends: what the slopes' change can carry from rounding. */
const slopeRounding = (ends: readonly DifferencedEnd[], k: number): number =>
  ends.reduce((total, { value, steps }) => total + (Number.EPSILON * Math.abs(value)) / Math.abs(steps[k] ?? 0), 0);

/** Whether the step s is shorter than the gradient's difference step and every slope change in y is within f's
 *  rounding over that step: y is then rounding alone, and its curvature is no measurement. A coordinate whose
 *  difference step is 0 at either end (fixed by the box) has no slope to change. */
export function isUnresolvedStep(s: readonly number[], y: readonly number[], ends: readonly DifferencedEnd[]): boolean {
  if (!(Math.sqrt(s.reduce((total, entry) => total + entry * entry, 0)) < SCIPY_STEP)) return false;
  return y.every((change, k) => ends.some(({ steps }) => (steps[k] ?? 0) === 0) || Math.abs(change) <= ROUNDING_UNITS * slopeRounding(ends, k));
}
