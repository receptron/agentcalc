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
// ln 2 split as fdlibm does: the high part has 32 significant bits, so k times it is exact, and so is its sum with a
// front's logarithm below 2^11 in size; adding k·ln 2 whole would round away the logarithm's last bits there.
const LN2_HIGH = 6.9314718036912381649e-1;
const LN2_LOW = 1.90821492927058770002e-10;

/** How far dividing by a lifts the lower answer above its front, in logarithms: −ln a for a below 1, else 0, so a
 *  shape of 1 or more never makes a front count as vanished sooner than before. */
export const lowerFrontLift = (a: number): number => (a < 1 ? -Math.log(a) : 0);

/** An upper bound, in logarithms, on how far the lower answer I = front · fraction / a stands above its front.
 *  The fraction is a·I/front = a∫₀ˣ t^(a−1)(1−t)^(b−1) dt / (x^a (1−x)^b), at most (1−x)^−max(1, b) since
 *  (1−t)^(b−1) is at most 1 for b ≥ 1 and at most (1−x)^(b−1) for b < 1. */
export const lowerAnswerLift = (logComplement: number, a: number, b: number): number => lowerFrontLift(a) - Math.max(1, b) * logComplement;

/** The power of 2 that brings e^logFront up into the normal doubles (0 when it is there already). */
const scaleBitsOf = (logFront: number): number =>
  logFront >= LOG_SMALLEST_NORMAL ? 0 : Math.min(MAX_SCALE_BITS, Math.ceil((LOG_SMALLEST_NORMAL - logFront) / Math.LN2));

/** The power of 2 that brings both the front and the answer, scale · front · fraction / a, into the normal doubles,
 *  so neither the front nor the quotient is rounded on the subnormals' grid before the last step. */
const scaleBitsFor = (logFront: number, fraction: number, a: number, scale: number): number =>
  Math.max(scaleBitsOf(logFront), scaleBitsOf(logFront + Math.log(fraction) - Math.log(a) + Math.log(scale)));

/** scale · front · fraction / a from ln front. Where the front or the answer is below the normal doubles, the front
 *  is formed 2^k larger and scaled back only after the division and the caller's scale, so the answer is rounded once
 *  at its own size. It is capped at the scale: divided by a tiny a, ln front's own rounding can carry it past 1. */
export function lowerTailFromFront(logFront: number, fraction: number, a: number, scale = 1): number {
  const bits = scaleBitsFor(logFront, fraction, a, scale);
  if (bits === 0) return Math.min(scale, scale * ((Math.exp(logFront) * fraction) / a));
  const scaledFront = Math.exp(logFront + bits * LN2_HIGH) * Math.exp(bits * LN2_LOW);
  const lastStep = Math.min(bits, MAX_STEP_BITS);
  return Math.min(scale, ((scaledFront * fraction) / a) * scale * 2 ** (lastStep - bits) * 2 ** -lastStep);
}
