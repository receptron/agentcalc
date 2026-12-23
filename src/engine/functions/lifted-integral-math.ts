/**
 * An integral of a nonnegative g far below 1, taken again with g lifted toward 1. The integrator's tolerance is
 * relative to its first estimate and halves with each piece it splits, so below about LIFT_BELOW it reaches the
 * subnormal range, where no halving meets it and the budget of pieces runs out on noise. Pure.
 */

// Below this an answer is taken again lifted; its square root of the smallest normal leaves the halvings room.
export const LIFT_BELOW = 2 ** -512;
// The lift stops short of bringing the answer to 1 by this many binary orders, so g's peak, above its mean, stays finite.
export const LIFT_MARGIN = 64;
// A zero may be every piece underflowed: it is taken again lifted by this, and stays 0 when it is a true zero.
export const ZERO_LIFT = 2 ** 64;

/** The lift for an answer `value` below LIFT_BELOW. */
export const liftFor = (value: number): number => (value === 0 ? ZERO_LIFT : 2 ** (Math.floor(-Math.log2(Math.abs(value))) - LIFT_MARGIN));

/** `integral(1)`, or where that is below LIFT_BELOW, `integral(lift) / lift`; the unlifted answer stands where the lifted
 *  one is not finite. `integral(lift)` integrates g·lift. */
export function liftedIntegral(integral: (lift: number) => number): number {
  const value = integral(1);
  if (!(Math.abs(value) < LIFT_BELOW)) return value;
  const lift = liftFor(value);
  const liftedValue = integral(lift);
  return Number.isFinite(liftedValue) ? liftedValue / lift : value;
}
