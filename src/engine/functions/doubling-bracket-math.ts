/**
 * The top of a quantile search's bracket, doubled from a start until it is past the root, and the bracket's
 * midpoint. The doubling stops below the largest double, so the largest double itself is tried last: a root above
 * it is not a double, and the search has no answer rather than answering the cap it stopped at.
 */

/** How a search widens its bracket upward and splits it. */
export interface BracketRule {
  top: (start: number, isBelowRoot: (x: number) => boolean) => number;
  midpoint: (low: number, high: number) => number;
  /** The largest answer the rule gives. */
  cap: number;
}

/** The first doubling of `start` not below the root, or the last one below the largest double. */
function cappedBracketTop(start: number, isBelowRoot: (x: number) => boolean): number {
  const state = { high: start };
  while (isBelowRoot(state.high) && state.high < Number.MAX_VALUE / 2) state.high *= 2;
  return state.high;
}

/** The first doubling of `start` not below the root, the largest double if only it is, or NaN if even it is below. */
export function doubledBracketTop(start: number, isBelowRoot: (x: number) => boolean): number {
  const high = cappedBracketTop(start, isBelowRoot);
  if (!isBelowRoot(high)) return high;
  return isBelowRoot(Number.MAX_VALUE) ? Number.NaN : Number.MAX_VALUE;
}

/** (low + high) / 2, halved first where the sum would overflow. */
export const bracketMidpoint = (low: number, high: number): number => (Number.isFinite(low + high) ? (low + high) / 2 : low / 2 + high / 2);

export const TO_LARGEST_DOUBLE: BracketRule = { top: doubledBracketTop, midpoint: bracketMidpoint, cap: Number.MAX_VALUE };

/** The cap itself: the last doubling of 1 the capped rule tries. */
export const BRACKET_CAP = cappedBracketTop(1, () => true);

/** The rule that stops at the cap and adds before halving. A caller whose next step cannot resolve a tail past the cap
 *  keeps it, so it answers as it did before the largest double was tried. */
export const CAPPED_BELOW_LARGEST: BracketRule = { top: cappedBracketTop, midpoint: (low, high) => (low + high) / 2, cap: BRACKET_CAP };
