/**
 * The top of a quantile search's bracket, doubled from a start until it is past the root, and the bracket's
 * midpoint. The doubling stops below the largest double, so the largest double itself is tried last: a root above
 * it is not a double, and the search has no answer rather than answering the cap it stopped at.
 */

/** The first doubling of `start` not below the root, the largest double if only it is, or NaN if even it is below. */
export function doubledBracketTop(start: number, isBelowRoot: (x: number) => boolean): number {
  const state = { high: start };
  while (isBelowRoot(state.high) && state.high < Number.MAX_VALUE / 2) state.high *= 2;
  if (!isBelowRoot(state.high)) return state.high;
  return isBelowRoot(Number.MAX_VALUE) ? Number.NaN : Number.MAX_VALUE;
}

/** (low + high) / 2, halved first where the sum would overflow. */
export const bracketMidpoint = (low: number, high: number): number => (Number.isFinite(low + high) ? (low + high) / 2 : low / 2 + high / 2);
