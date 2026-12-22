/** When scipy's least-distance step cannot resolve its denominator, and the subproblem its retry solves. Pure. */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { exactDot } from "./exact-residual-math";
import { factorTimes } from "./ldl-factor-math";
import type { VariableBound } from "./linear-program-math";
import { subproblemStep, type SubproblemInput } from "./slsqp-subproblem-math";

// scipy's ldp divides by fac = 1 − hᵀy, exactly 1/(1 + ‖z‖²) for z the least-distance solution, and stops with mode 4
// where (1 + fac) − 1 is not positive; its dot product and NNLS round hᵀy by a few ε for each coordinate.
const DENOMINATOR_ROUNDING_SHARE = 4 * Number.EPSILON;
// scipy's first retry weighs its extra variable by 100 in B's square root; each later one by ten times more, which
// only raises the distance, so the first decides whether any retry resolves the denominator.
const FIRST_RETRY_WEIGHT = 100;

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

/** scipy's first retry after mode 4: one more variable δ ∈ [0, 1], weighed in B by its weight squared, scaling each
 *  violated inequality's value and each equality's by (1 − δ). */
export function augmentedSubproblem(input: SubproblemInput): SubproblemInput {
  const n = input.gradient.length;
  const { lower, diagonal } = input.curvature;
  return {
    curvature: { lower: [...lower.map((row) => [...row, 0]), [...Array.from({ length: n }, () => 0), 1]], diagonal: [...diagonal, FIRST_RETRY_WEIGHT ** 2] },
    gradient: [...input.gradient, 0],
    box: [...Array.from({ length: n }, (_, k) => input.box[k] ?? { lower: -Infinity, upper: Infinity }), { lower: 0, upper: 1 }],
    inequalityValues: input.inequalityValues,
    inequalityGradients: input.inequalityGradients.map((row, at) => [...row, -Math.max(input.inequalityValues[at] ?? 0, 0)]),
    equalityValues: input.equalityValues,
    equalityGradients: input.equalityGradients.map((row, at) => [...row, -(input.equalityValues[at] ?? 0)]),
  };
}

/** Whether scipy can stop with status 4 here: the denominator is lost for the step, and for its first retry's step. */
export function isDenominatorLost(input: SubproblemInput, d: readonly number[]): boolean {
  const free = freeCount(input.box, d.length);
  if (!isLeastDistanceUnresolved(leastDistanceSquared(input, d), free)) return false;
  const retry = augmentedSubproblem(input);
  const retried = subproblemStep(retry);
  if (isSpreadsheetErrorValue(retried) || retried.relaxation > 0) return true;
  return isLeastDistanceUnresolved(leastDistanceSquared(retry, retried.d), free + 1);
}
