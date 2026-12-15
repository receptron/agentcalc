/**
 * The lower side of the incomplete beta's continued fraction, I_x(a, b) = front · fraction / a, at the bottom of
 * the doubles. A shape a below 1 lifts the answer above the front, so a front that underflows can still leave a
 * representable answer; and a front formed as a subnormal is rounded to the subnormals' coarser grid before the
 * division, which a shape below 1 then magnifies.
 */

/** ln of half the smallest positive double: e to anything above it rounds up to the smallest, below it to 0. */
export const LOG_HALF_SMALLEST = Math.log(Number.MIN_VALUE) - Math.LN2;
/** The room, in logarithms, between half the smallest double and the smallest, which a lower answer rounds up across.
 *  An exact tie at half is decided by the logarithms' own rounding, so it may come out either way. */
export const ROUND_UP_ROOM = Math.LN2;
// ln of the smallest normal double: from here down e^y is subnormal and keeps fewer digits.
const LOG_SMALLEST_NORMAL = Math.log(2 ** -1022);
// The largest power of 2 whose reciprocal is itself a normal double. Scaling back takes two such steps: the first
// leaves any answer that does not vanish (at least a quarter of the smallest double) normal, so only the second rounds.
const MAX_STEP_BITS = 1022;
const MAX_SCALE_BITS = 2 * MAX_STEP_BITS;
// ln 2 split as fdlibm does: the high part has 32 significant bits, so k times it is exact. Its sum with ln front is
// exact too, because k is the front's own and the sum lands just above ln of the smallest normal double, in a binade no
// finer than the front's; adding k·ln 2 whole would round away the logarithm's last bits there.
const LN2_HIGH = 6.9314718036912381649e-1;
const LN2_LOW = 1.90821492927058770002e-10;
// One bit above the normal threshold, so the low part of ln 2, applied after the exponential, cannot drop it below.
const HEADROOM_BITS = 1;

/** How far dividing by a lifts the lower answer above its front, in logarithms: −ln a for a below 1, else 0, so a
 *  shape of 1 or more never makes a front count as vanished sooner than before. */
export const lowerFrontLift = (a: number): number => (a < 1 ? -Math.log(a) : 0);

/** An upper bound, in logarithms, on how far the lower answer I = front · fraction / a stands above its front.
 *  The fraction is a·I/front = a∫₀ˣ t^(a−1)(1−t)^(b−1) dt / (x^a (1−x)^b), at most (1−x)^−max(1, b) since
 *  (1−t)^(b−1) is at most 1 for b ≥ 1 and at most (1−x)^(b−1) for b < 1. */
export const lowerAnswerLift = (logComplement: number, a: number, b: number): number => lowerFrontLift(a) - Math.max(1, b) * logComplement;

/** The power of 2 that brings e^logValue up into the normal doubles, with a bit to spare (0 when it is there already). */
const scaleBitsOf = (logValue: number): number =>
  logValue >= LOG_SMALLEST_NORMAL ? 0 : Math.min(MAX_SCALE_BITS, Math.ceil((LOG_SMALLEST_NORMAL - logValue) / Math.LN2) + HEADROOM_BITS);

/** e^logFront · 2^frontBits through the split ln 2, or e^logFront when the front is a normal double already. */
const raisedFront = (logFront: number, frontBits: number): number =>
  frontBits === 0 ? Math.exp(logFront) : Math.exp(logFront + frontBits * LN2_HIGH) * Math.exp(frontBits * LN2_LOW);

/** scale · front · fraction / a from ln front, for a scale from ½ to 1. Where the front or the answer is below the
 *  normal doubles, the front is formed 2^k larger (its own bits through the logarithm, any more the answer needs as an
 *  exact power of 2) and scaled back only after the division and the scale, so the answer is rounded once. Since the
 *  fraction is at least 1, that larger front stays finite. It is capped at the scale: divided by a tiny a, ln front's
 *  own rounding can carry it past 1. */
export function lowerTailFromFront(logFront: number, fraction: number, a: number, scale = 1): number {
  const frontBits = scaleBitsOf(logFront);
  const answerBits = scaleBitsOf(logFront + Math.log(fraction) - Math.log(a) + Math.log(scale));
  if (frontBits === 0 && answerBits === 0) return Math.min(scale, scale * ((Math.exp(logFront) * fraction) / a));
  const extraBits = Math.min(Math.max(0, answerBits - frontBits), MAX_STEP_BITS);
  const bits = frontBits + extraBits;
  const lastStep = Math.min(bits, MAX_STEP_BITS);
  const quotient = ((raisedFront(logFront, frontBits) * 2 ** extraBits * fraction) / a) * scale;
  return Math.min(scale, quotient * 2 ** (lastStep - bits) * 2 ** -lastStep);
}
