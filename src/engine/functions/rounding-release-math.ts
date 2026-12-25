/**
 * When the active-set search may take a release back as rounding. In exact arithmetic, releasing a working inequality
 * whose multiplier is negative lets the next step move away from it (Nocedal and Wright, Theorem 16.5), but the
 * computed step rounds too, so a self-block alone proves nothing: the search also needs an exact KKT certificate at x
 * (exact-kkt-math.ts). This is the step half of that test. Pure.
 */

/** A constraint a step meets: its index, the share of the step that reaches it, and that share's rounding (a few ε
 *  of the terms of normal·x − rhs, over the approach). */
export interface BlockingShare {
  index: number;
  length: number;
  lengthNoise: number;
}

/** Whether a row released at x stops the step before it moves: it blocks first, within the length's rounding, and short
 *  of the full step a non-ray takes. Any row released since x last moved counts, so a cycle through several releases
 *  at one point is caught when it comes back to one of them. */
export const isRoundingRelease = (released: readonly number[], blocking: BlockingShare | undefined, ray: boolean): boolean =>
  blocking !== undefined && released.includes(blocking.index) && blocking.length <= blocking.lengthNoise && (ray || blocking.length < 1);

/** The share of the step taken to `blocking`: none where that share is within its own rounding, moves no entry of x
 *  past the rounding `drift` bounds in it, and the row passes exactly through the vertex the rows held and released
 *  at x define, as x then meets the row already and the step would move x by rounding alone. A row released at this
 *  x keeps its share, so the search does not take a release back without x moving. */
export const blockingShareTaken = (
  released: readonly number[],
  blocking: BlockingShare,
  direction: readonly number[],
  drift: readonly number[],
  meetsHeldVertex: () => boolean,
): number =>
  blocking.length > 0 &&
  blocking.length <= blocking.lengthNoise &&
  !released.includes(blocking.index) &&
  movesWithinDrift(blocking.length, direction, drift) &&
  meetsHeldVertex()
    ? 0
    : blocking.length;

/** Whether `length` along `direction` moves each entry by no more than its drift. */
const movesWithinDrift = (length: number, direction: readonly number[], drift: readonly number[]): boolean =>
  direction.every((value, at) => Math.abs(length * value) <= (drift[at] ?? 0));

/** Whether two lists of row indices, each holding a row at most once, name the same rows. */
export const isSameRowSet = (rows: readonly number[], others: readonly number[]): boolean =>
  rows.length === others.length && rows.every((row) => others.includes(row));
