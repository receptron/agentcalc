/**
 * When the active-set search may take a release back as rounding. In exact arithmetic, releasing a working inequality
 * whose multiplier is negative lets the next step move away from it (Nocedal and Wright, Theorem 16.5), but the
 * computed step rounds too, so a self-block alone proves nothing. A release is taken back only when both hold: the
 * solve leaves the multiplier's sign open, and the row released stops the very next step before it moves. Pure.
 */

/** A constraint a step meets: its index, the share of the step that reaches it, and that share's rounding (a few ε
 *  of the terms of normal·x − rhs, over the approach). */
export interface BlockingShare {
  index: number;
  length: number;
  lengthNoise: number;
}

/** A multiplier, its rounding, and the exact correction its solve leaves with that correction's own rounding. */
export interface SolvedMultiplier {
  value: number;
  noise: number;
  correction: number;
  correctionRounding: number;
}

/** Whether the solve leaves the multiplier's sign open: corrected, it is within its rounding plus the correction's
 *  size, so the computed value's sign may be the solve's own error. */
export const isSignOpen = (multiplier: SolvedMultiplier): boolean =>
  Math.abs(multiplier.value + multiplier.correction) <= multiplier.noise + Math.abs(multiplier.correction) + multiplier.correctionRounding;

/** Whether the row released stops the step before it moves: it blocks first, within the length's rounding, and short
 *  of the full step a non-ray takes. */
export const isRoundingRelease = (released: number, blocking: BlockingShare | undefined, ray: boolean): boolean =>
  blocking !== undefined && blocking.index === released && blocking.length <= blocking.lengthNoise && (ray || blocking.length < 1);
