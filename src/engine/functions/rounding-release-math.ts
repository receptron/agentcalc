/**
 * When the active-set search may take a release back as rounding. In exact arithmetic, releasing a working inequality
 * whose multiplier is negative lets the next step move away from it (Nocedal and Wright, Theorem 16.5), but the
 * computed step rounds too, so a self-block alone proves nothing: the search also needs the multiplier's exact sign
 * (exact-multiplier-sign-math.ts). This is the step half of that test. Pure.
 */

/** A constraint a step meets: its index, the share of the step that reaches it, and that share's rounding (a few ε
 *  of the terms of normal·x − rhs, over the approach). */
export interface BlockingShare {
  index: number;
  length: number;
  lengthNoise: number;
}

/** Whether the row released stops the step before it moves: it blocks first, within the length's rounding, and short
 *  of the full step a non-ray takes. */
export const isRoundingRelease = (released: number, blocking: BlockingShare | undefined, ray: boolean): boolean =>
  blocking !== undefined && blocking.index === released && blocking.length <= blocking.lengthNoise && (ray || blocking.length < 1);
