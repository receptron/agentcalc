/**
 * INTERP and SPLINE on known points shifted near 1 by powers of two. Their slopes divide y by x and their
 * systems multiply widths together, so x or y far from 1 overflow or underflow on the way though the curve
 * is representable. Known x and the x asked are shifted by the power of two that brings the largest known
 * |x| near 1 (into [1, 2), or just below 1 where log2 rounds a value just below a power of two up), known
 * y by the one for y, and the answer is shifted back by y's. The points are shifted only when every value
 * comes back exactly (none passes the largest number or loses digits below the smallest normal one), so a
 * shift never loses what the data as written holds; where no step on the data as written leaves the normal
 * numbers, every step is the same step shifted and the answer the same, bit for bit, and where one does,
 * the shifted steps keep the digits it lost. Pure.
 */

import { scaleExponent } from "./equilibration";
import type { KnownPoints } from "./interpolation-math";
import { timesPowerOfTwo } from "./scaledNumber";

export interface ShiftedPoints {
  points: KnownPoints;
  /** The x asked, shifted with the known x. */
  x: number;
  /** Known x were divided by 2^xExponent. */
  xExponent: number;
  /** Known y were divided by 2^yExponent; an answer is multiplied back by it. */
  yExponent: number;
}

const dividedBy = (values: readonly number[], exponent: number): number[] => values.map((value) => timesPowerOfTwo(value, -exponent));

/** Whether every value shifted by 2^-exponent comes back exactly when shifted by 2^exponent. */
const keepsEvery = (values: readonly number[], exponent: number): boolean =>
  values.every((value) => timesPowerOfTwo(timesPowerOfTwo(value, -exponent), exponent) === value);

/** The exponent whose shift brings the largest of `values` near 1, or null when that shift would lose one
 *  of `kept` (`values` unless given): past the largest number, or digits below the smallest normal one. */
export function exactShiftExponent(values: readonly number[], kept: readonly number[] = values): number | null {
  const exponent = scaleExponent(values);
  return keepsEvery(kept, exponent) ? exponent : null;
}

/** The known points and the x asked, each axis shifted so its largest known magnitude is near 1, below 2; left
 *  as written when either shift would lose a value, since one axis shifted alone can push slopes out of range. */
export function shiftedNearOne(points: KnownPoints, x: number): ShiftedPoints {
  const [xExponent, yExponent] = [exactShiftExponent(points.xs, [...points.xs, x]), exactShiftExponent(points.ys)];
  if (xExponent === null || yExponent === null) return { points, x, xExponent: 0, yExponent: 0 };
  return { points: { xs: dividedBy(points.xs, xExponent), ys: dividedBy(points.ys, yExponent) }, x: timesPowerOfTwo(x, -xExponent), xExponent, yExponent };
}

/** An answer found on shifted points, at the points' own scale. */
export const shiftedBack = (value: number, { yExponent }: ShiftedPoints): number => timesPowerOfTwo(value, yExponent);

// Shifted known x lie in (−2, 2), so two widths side by side span less than 4, and what pivoting compares
// with 1 in scipy's three-point system (a width, or 2·width + width) is below 8: any size of 1 from 8 up
// compares as 1 itself does, and capping it there keeps it, and the rows it multiplies, inside the range.
const WIDEST_EXPONENT = 3;

/** What 1 in the data's x is on shifted points, capped at 8: where 1 stands beside widths in a system,
 *  partial pivoting then compares the widths with it as it compares the unshifted widths with 1. */
export const shiftedUnit = ({ xExponent }: ShiftedPoints): number => 2 ** Math.min(-xExponent, WIDEST_EXPONENT);
