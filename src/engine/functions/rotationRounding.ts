/**
 * An estimate of the rounding a one-sided Jacobi work column carries: how far its entries may be from the exact
 * rotations of the matrix as given. A column far longer than its estimate is a direction the sweeps resolved; one no
 * longer than it may be rounding alone. Pure.
 */

import type { Rotation } from "./linear-algebra-math";
import { timesPowerOfTwo } from "./scaledNumber";

// Each rotated entry is two products and a sum, from a cosine and sine themselves rounded: a few ε of its parts.
const ROUNDINGS_PER_ROTATION = 4;
// Below the normal range an operation rounds by up to half of this in absolute terms, whatever its size.
const SMALLEST_SUBNORMAL = 2 ** -1074;
// A direction whose estimate is within this share of its length is kept: far above ε, far below 1.
const RESOLVED_SHARE = Math.sqrt(Number.EPSILON);

/** The pair's estimates after `rotation`, from their estimates and lengths before it; `support` rows can round. */
export function rotatedRoundings(
  [first, second]: [number, number],
  [firstLength, secondLength]: [number, number],
  { cos, sin }: Rotation,
  support: number,
): [number, number] {
  const [c, s] = [Math.abs(cos), Math.abs(sin)];
  const own = (along: number, across: number): number => ROUNDINGS_PER_ROTATION * Number.EPSILON * (along + across) + support * SMALLEST_SUBNORMAL;
  return [c * first + s * second + own(c * firstLength, s * secondLength), s * first + c * second + own(s * firstLength, c * secondLength)];
}

/** A column's estimate after shifting by a power of two: each entry the shift did not keep exactly rounded below normal. */
export const shiftRounding = (original: readonly number[], shifted: readonly number[], exponent: number): number =>
  original.reduce((total, value, row) => (value === timesPowerOfTwo(shifted[row] ?? 0, exponent) ? total : total + SMALLEST_SUBNORMAL), 0);

/** Whether a column of `length` is resolved beyond its estimated `rounding`. */
export const isResolved = (length: number, rounding: number): boolean => rounding <= RESOLVED_SHARE * length;
