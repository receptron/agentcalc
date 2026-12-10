/**
 * INTERP and SPLINE on known points shifted near 1 by powers of two. Their slopes divide y by x and their
 * systems multiply widths together, so x or y far from 1 overflow or underflow on the way though the curve
 * is representable. Known x and the x asked are shifted by the power of two that brings the largest known
 * |x| near 1 (into [1, 2), or just below 1 where log2 rounds a value just below a power of two up), known
 * y by the one for y, and the answer is shifted back by y's. The points are shifted when every x comes back
 * exactly (none passes the largest number or loses digits below the smallest normal one); where every y
 * does too, a shift never loses what the data as written holds: where no step on the data as written
 * leaves the normal numbers, every step is the same step shifted and the answer the same, bit for bit, and
 * where one does, the shifted steps keep the digits it lost. Known y spanning past the range of a number
 * (a subnormal beside values far above 1) are shifted down only as far as the spline's cubic terms need to
 * stay inside the range (lossyShiftExponent), which loses digits only below the largest |y| times the
 * smallest number, and a known x then answers its known y as written. Pure.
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

// The spline's cubic term divides y by the cube of a width; past the largest exponent less the headroom a
// step is near passing the largest number.
const CUBE = 3;
const LARGEST_EXPONENT = 1023;
const HEADROOM_BITS = 16;

const narrowestWidth = (xs: readonly number[]): number =>
  xs.slice(1).reduce((narrowest, x, i) => Math.min(narrowest, x - (xs[i] ?? 0)), Number.POSITIVE_INFINITY);

/** For known y that cannot be shifted exactly (a subnormal beside values far above 1): the smallest shift
 *  down, at most the full one, keeping y over the cube of the narrowest shifted width inside the range. Any
 *  shift down loses digits of the tiny y, so it is taken only where the terms would pass the largest number. */
export function lossyShiftExponent(ys: readonly number[], shiftedXs: readonly number[]): number {
  const full = scaleExponent(ys);
  const narrowness = Math.max(0, -Math.floor(Math.log2(narrowestWidth(shiftedXs))));
  return Math.max(0, Math.min(full, full + CUBE * narrowness + HEADROOM_BITS - LARGEST_EXPONENT));
}

/** The known points and the x asked, each axis shifted so its largest known magnitude is near 1, below 2,
 *  y only as far as lossyShiftExponent allows where its full shift would lose digits; left as written where
 *  x's shift would lose a value, since y shifted alone over x far from 1 can make the spline's terms underflow. */
export function shiftedNearOne(points: KnownPoints, x: number): ShiftedPoints {
  const xExponent = exactShiftExponent(points.xs, [...points.xs, x]);
  if (xExponent === null) return { points, x, xExponent: 0, yExponent: 0 };
  const xs = dividedBy(points.xs, xExponent);
  const yExponent = exactShiftExponent(points.ys) ?? lossyShiftExponent(points.ys, xs);
  return { points: { xs, ys: dividedBy(points.ys, yExponent) }, x: timesPowerOfTwo(x, -xExponent), xExponent, yExponent };
}

/** An answer found on shifted points, at the points' own scale. */
export const shiftedBack = (value: number, { yExponent }: ShiftedPoints): number => timesPowerOfTwo(value, yExponent);

/** What `answerOn` answers on the points shifted near 1, shifted back; at a known x whose shift lost digits
 *  of a known y, that y as written. */
export function answeredShifted(points: KnownPoints, x: number, answerOn: (shifted: ShiftedPoints) => number): number {
  const shifted = shiftedNearOne(points, x);
  const knot = points.xs.indexOf(x);
  if (knot >= 0 && !keepsEvery(points.ys, shifted.yExponent)) return points.ys[knot] ?? 0;
  return shiftedBack(answerOn(shifted), shifted);
}
