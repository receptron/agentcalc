/** When scipy's least-distance step cannot resolve its denominator. Pure. */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { exactDot } from "./exact-residual-math";
import { factorTimes } from "./ldl-factor-math";
import type { VariableBound } from "./linear-program-math";
import { subproblemStep, type SubproblemInput } from "./slsqp-subproblem-math";

// scipy's ldp divides by fac = 1 − hᵀy, exactly 1/(1 + ‖z‖²) for z the least-distance solution, and stops with mode 4
// where (1 + fac) − 1 is not positive; its dot product and NNLS round hᵀy by a few ε for each coordinate.
const DENOMINATOR_ROUNDING_SHARE = 4 * Number.EPSILON;

/** Whether fac for a least-distance solution of squared norm `distanceSquared`, over `coordinates`, lies within the
 *  rounding that can take scipy's computed fac to 0: scipy can then stop with mode 4 before any step. */
export function isLeastDistanceUnresolved(distanceSquared: number, coordinates: number): boolean {
  // A distance that is not a number cannot show the denominator resolved; a rounded negative one is 0.
  if (Number.isNaN(distanceSquared)) return true;
  return 1 / (1 + Math.max(distanceSquared, 0)) <= DENOMINATOR_ROUNDING_SHARE * (coordinates + 1);
}

const isFixed = (side: VariableBound | undefined): boolean => (side?.lower ?? -Infinity) >= (side?.upper ?? Infinity);

/** The coordinates the box leaves free: scipy drops fixed ones. */
export const freeCount = (box: readonly VariableBound[], coordinates: number): number =>
  Array.from({ length: coordinates }, (_, k) => box[k]).filter((side) => !isFixed(side)).length;

/** ‖z‖² for scipy's least-distance problem: step d's distance, in B's metric, from the step the equalities alone give,
 *  fixed coordinates held; not a number where the equalities alone give no step. */
export function leastDistanceSquared(input: SubproblemInput, d: readonly number[]): number {
  const box = d.map((_, k) => input.box[k]).map((side) => (side && isFixed(side) ? side : { lower: -Infinity, upper: Infinity }));
  const free = subproblemStep({ ...input, box, inequalityValues: [], inequalityGradients: [] });
  if (isSpreadsheetErrorValue(free) || free.relaxation > 0) return Number.NaN;
  const apart = d.map((entry, k) => entry - (free.d[k] ?? 0));
  return exactDot(apart, factorTimes(input.curvature, apart));
}

/** Whether scipy's least-distance step loses its denominator here, on its first attempt (status 4, then its retry,
 *  which MINIMIZE does not follow). */
export const isDenominatorLost = (input: SubproblemInput, d: readonly number[]): boolean =>
  isLeastDistanceUnresolved(leastDistanceSquared(input, d), freeCount(input.box, d.length));
