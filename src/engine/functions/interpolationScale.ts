/**
 * INTERP and SPLINE on known points shifted near 1 by powers of two. Their slopes divide y by x and their
 * systems multiply widths together, so x or y far from 1 overflow or underflow on the way though the curve
 * is representable. Known x and the x asked are shifted by the power of two that brings the largest known
 * |x| near 1 (into [1, 2), or just below 1 where log2 rounds a value just below a power of two up), known
 * y by the one for y, and the answer is shifted back by y's. An axis is shifted only when every value on it
 * comes back exactly (none passes the largest number or loses digits below the smallest normal one), so a
 * shift never loses what the data as written holds; where no step on the data as written leaves the normal
 * numbers, every step is the same step shifted and the answer the same, bit for bit, and where one does,
 * the shifted steps keep the digits it lost. Known y spanning past the range of a number cannot be shifted
 * so; x is then shifted alone, since x far from 1 would push the spline's widths, and its cubic terms, out
 * of range. Pure.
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

const asWritten = (points: KnownPoints, x: number): ShiftedPoints => ({ points, x, xExponent: 0, yExponent: 0 });

/** The known points and the x asked, each axis shifted so its largest known magnitude is near 1, below 2: x
 *  alone where y's shift would lose a value, and neither where x's would, since y shifted alone over x far
 *  from 1 can push the spline's terms out of range. */
export function shiftedNearOne(points: KnownPoints, x: number): ShiftedPoints {
  const xExponent = exactShiftExponent(points.xs, [...points.xs, x]);
  if (xExponent === null) return asWritten(points, x);
  const yExponent = exactShiftExponent(points.ys) ?? 0;
  return { points: { xs: dividedBy(points.xs, xExponent), ys: dividedBy(points.ys, yExponent) }, x: timesPowerOfTwo(x, -xExponent), xExponent, yExponent };
}

/** An answer found on shifted points, at the points' own scale. */
export const shiftedBack = (value: number, { yExponent }: ShiftedPoints): number => timesPowerOfTwo(value, yExponent);

/** What `answerOn` answers on the points shifted near 1, shifted back. Where x alone was shifted and that
 *  answer is not finite, the answer on the points as written: y far above 1 over x widths near 1 can pass
 *  the largest number where the widths as written keep it in range. */
export function answeredShifted(points: KnownPoints, x: number, answerOn: (shifted: ShiftedPoints) => number): number {
  const shifted = shiftedNearOne(points, x);
  const answer = shiftedBack(answerOn(shifted), shifted);
  const xAlone = shifted.xExponent !== 0 && exactShiftExponent(points.ys) === null;
  return Number.isFinite(answer) || !xAlone ? answer : answerOn(asWritten(points, x));
}
