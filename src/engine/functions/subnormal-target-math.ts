/**
 * The scale an inverse distribution compares its target probability and the tail at. Below the smallest normal double
 * the tails' grid is coarse: a tail within half a unit of a subnormal target rounds onto it, so a comparison of the two
 * would be decided by that rounding. There both are taken a power of 2 higher, the tail scaled before its last rounding,
 * where the doubles keep their full precision. A normal target is compared as it stands.
 */

import { SMALLEST_NORMAL } from "../decimalText";

// Lifts the smallest subnormal into the normal doubles with bits to spare; a tail of 1 scaled by it is far from overflow.
const TARGET_SHIFT_BITS = 64;
export const SUBNORMAL_TARGET_SCALE = 2 ** TARGET_SHIFT_BITS;

// ln 2 split as fdlibm splits it: the high part has its low bits clear, so a whole multiple of it adds to ln y exactly.
const LN2_HIGH = 6.9314718036912381649e-1;
const LN2_LOW = 1.90821492927058770002e-10;

/** The power of 2 an inverse scales `target` and the tail it is compared with by: above 1 only for a subnormal target. */
export const targetScale = (target: number): number => (Math.abs(target) < SMALLEST_NORMAL ? SUBNORMAL_TARGET_SCALE : 1);

/** scale · e^logValue for a power-of-2 scale. Where e^logValue is subnormal and the scale above 1, it is formed from
 *  ln of the scaled value, so it is rounded once in the normal doubles; elsewhere the scale multiplies exactly. */
export function scaledExp(logValue: number, scale: number): number {
  const value = Math.exp(logValue);
  if (scale <= 1 || value >= SMALLEST_NORMAL) return value * scale;
  const bits = Math.round(Math.log2(scale));
  return Math.exp(logValue + bits * LN2_HIGH) * Math.exp(bits * LN2_LOW);
}
