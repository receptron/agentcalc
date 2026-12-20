/**
 * Whether the active-set search released a constraint on rounding alone. In exact arithmetic, releasing a working
 * inequality whose multiplier is negative lets the next step move away from it (Nocedal and Wright, Theorem 16.5), so a
 * step that the constraint just released blocks within its own length's rounding shows that the multiplier's sign was
 * rounding. Pure.
 */

/** A constraint a step meets: its index, the share of the step that reaches it, and that share's rounding (a few ε
 *  of the terms of normal·x − rhs, over the approach). */
export interface BlockingShare {
  index: number;
  length: number;
  lengthNoise: number;
}

/** Whether the step after releasing `released` is blocked by that same constraint before it moves beyond rounding. */
export const isRoundingRelease = (released: number, blocking: BlockingShare | undefined): boolean =>
  blocking !== undefined && blocking.index === released && blocking.length <= blocking.lengthNoise;
