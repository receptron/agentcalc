/**
 * One column of MSOLVE's B solved against A's equilibrated decomposition, at a power of two chosen from the
 * solution itself: solved once with the column's largest entry near 1 (shifted further down while that
 * overflows), then again with the solution's largest entry just under the largest number, so its small
 * entries keep their digits. A solution already above that line is solved at its own size first (or as near
 * it as the column allows), since shifting it down would lose entries the answer holds. Shifts by powers of
 * two are exact, so B times a power of two is answered as B, shifted, unless a frame over- or underflows,
 * and these choices keep every frame as far from both as the answer allows. Pure.
 */

import { solve, type Decomposition } from "./matrix-math";
import { relativeTopExponent, scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

/** The solution is values · 2^exponent. */
export interface ScaledSolution {
  readonly values: number[];
  readonly exponent: number;
}

// 2^LARGEST_EXPONENT is the largest power of two, and the column is 0 once shifted below 2^SMALLEST_POWER.
const LARGEST_EXPONENT = 1023;
const SMALLEST_POWER = -1074;
// Binary places left above the solution's largest entry for the substitution's sums.
const HEADROOM = 64;
// While the solution overflows, the column is shifted down this many binary places at a time.
const OVERFLOW_STEP = 64;
const OVERFLOW_STEPS = Math.ceil(-SMALLEST_POWER / OVERFLOW_STEP);

const isFiniteSolution = ({ values }: ScaledSolution): boolean => values.every(Number.isFinite);

/** Solves for `column` shifted as A's rows and then by 2^-exponent. */
const solvedAt = (decomposition: Decomposition, column: readonly number[], rowExponents: readonly number[], exponent: number): ScaledSolution => ({
  values: solve(
    decomposition,
    column.map((value, row) => timesPowerOfTwo(value, -((rowExponents[row] ?? 0) + exponent))),
  ),
  exponent,
});

/** The first finite solution, stepping the column down from 2^-`exponent`; the last tried after `steps`. */
function firstFinite(attempt: (exponent: number) => ScaledSolution, exponent: number, steps: number): ScaledSolution {
  const solution = attempt(exponent);
  return isFiniteSolution(solution) || steps === 0 ? solution : firstFinite(attempt, exponent + OVERFLOW_STEP, steps - 1);
}

/** Y with A'·Y = the column shifted as A's rows, as a scaled solution: entry i of X is 2^-C_i times its value. */
export function solvedColumn(decomposition: Decomposition, column: readonly number[], rowExponents: readonly number[]): ScaledSolution {
  const attempt = (exponent: number): ScaledSolution => solvedAt(decomposition, column, rowExponents, exponent);
  const top = relativeTopExponent(column, rowExponents);
  if (top === null) return attempt(0);
  const first = firstFinite(attempt, top, OVERFLOW_STEPS);
  if (!isFiniteSolution(first) || first.values.every((value) => value === 0)) return first;
  const headExponent = first.exponent + scaleExponent(first.values) - (LARGEST_EXPONENT - HEADROOM);
  const ownSize = Math.max(0, top - LARGEST_EXPONENT);
  const placements = headExponent > ownSize ? [ownSize, headExponent] : [headExponent];
  return placements.map(attempt).find(isFiniteSolution) ?? first;
}
