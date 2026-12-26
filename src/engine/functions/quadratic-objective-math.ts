/**
 * A quadratic program's objective ½·xᵀ·Q·x + c·x at a point, in doubles that overflow only when the value does. Pure.
 */

import { scaleExponent } from "./equilibration";
import { exactDot } from "./exact-residual-math";
import type { Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";

/** u·v summed exactly with u and v each shifted by a power of two to a largest entry near 1, then shifted back: it
 *  overflows only when the sum does, and terms that cancel cancel exactly. */
function shiftedDot(u: readonly number[], v: readonly number[]): number {
  const uExponent = scaleExponent(u);
  const vExponent = scaleExponent(v);
  const shift = (values: readonly number[], exponent: number): number[] => values.map((value) => timesPowerOfTwo(value, -exponent));
  return timesPowerOfTwo(exactDot(shift(u, uExponent), shift(v, vExponent)), uExponent + vExponent);
}

/** ½·xᵀ·Q·x + c·x as one exact sum, x·(Q·x/2) and c·x together. */
export function objectiveAt(q: Matrix, c: readonly number[], x: readonly number[]): number {
  const halfCurvature = q.map((row) => shiftedDot(row, x) / 2);
  return shiftedDot([...x, ...x], [...halfCurvature, ...c]);
}
