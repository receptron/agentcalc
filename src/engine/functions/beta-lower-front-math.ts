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
// The largest power of 2 whose reciprocal is itself a normal double; a shift by up to twice it takes two such steps.
const MAX_STEP_BITS = 1022;
const MAX_SCALE_BITS = 2 * MAX_STEP_BITS;
// ln 2 split as fdlibm does: the high part has 32 significant bits, so k times it is exact. Below k's cap its sum with
// ln front is exact too: the sum lands just above ln of the smallest normal double, in a binade no finer than the
// front's. Adding k·ln 2 whole would round away the logarithm's last bits there.
const LN2_HIGH = 6.9314718036912381649e-1;
const LN2_LOW = 1.90821492927058770002e-10;
// One bit above the normal threshold, so the low part of ln 2, applied after the exponential, cannot drop it below.
const HEADROOM_BITS = 1;

/** How far a scale above 1 lifts the lower answer above its front, in logarithms; one below 1 lifts nothing, so the
 *  test of a vanished front is never tightened by it. */
export const lowerScaleLift = (scale: number): number => (scale > 1 ? Math.log(scale) : 0);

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

/** e^logFront · 2^bits: through the split ln 2 for a front below the normal doubles, else exactly from e^logFront. */
const raisedFront = (logFront: number, bits: number): number =>
  logFront >= LOG_SMALLEST_NORMAL ? Math.exp(logFront) * 2 ** bits : Math.exp(logFront + bits * LN2_HIGH) * Math.exp(bits * LN2_LOW);

/** value · 2^bits, exact while it stays finite. */
const shiftedUp = (value: number, bits: number): number => value * 2 ** Math.min(bits, MAX_STEP_BITS) * 2 ** Math.max(0, bits - MAX_STEP_BITS);

/** value · 2^−bits: the first step exact for any answer that does not vanish, so only the second rounds. */
const shiftedDown = (value: number, bits: number): number => value * 2 ** -Math.max(0, bits - MAX_STEP_BITS) * 2 ** -Math.min(bits, MAX_STEP_BITS);

/** scale · front · fraction / a from ln front, for a power-of-2 scale. Where the front, or scale · front for a scale
 *  below 1, is below the normal doubles, the front is formed 2^k larger and a is taken 2^k larger with it, so the scale
 *  is exact and the division is the one rounding of the answer, as it was for a normal front. Only where a · 2^k
 *  overflows is the quotient scaled back. It is capped at the scale: divided by a tiny a, ln front's own rounding can
 *  carry it past 1. */
export function lowerTailFromFront(logFront: number, fraction: number, a: number, scale = 1): number {
  const frontBits = scaleBitsOf(logFront + Math.log(Math.min(1, scale)));
  const unscaled = raisedFront(logFront, frontBits) * fraction;
  const answer = Number.isFinite(unscaled * scale) ? quotientOf(unscaled * scale, a, frontBits) : quotientOf(unscaled, a, frontBits) * scale;
  return Math.min(scale, answer);
}

/** numerator / (a · 2^frontBits). A scale above 1 is applied after it only where it would overflow the numerator: the
 *  answer is then far above the subnormals, where the extra rounding is harmless. */
function quotientOf(numerator: number, a: number, frontBits: number): number {
  const denominator = shiftedUp(a, frontBits);
  return Number.isFinite(denominator) ? numerator / denominator : shiftedDown(numerator / a, frontBits);
}
