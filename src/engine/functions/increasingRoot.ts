/** The root of an increasing function on (0, ∞), found to the last bit a double holds. */

/** How many times the bracket may halve downward or double upward before giving up. */
const MAX_WIDENINGS = 1100;
/** Bisections enough to go from any double bracket to two adjacent doubles. */
const MAX_BISECTIONS = 2200;

/** A bracket [low, high] around `start` where `increasing` goes from at most 0 to at least 0, or null. */
function bracketOf(increasing: (x: number) => number, start: number): { low: number; high: number } | null {
  const bracket = { low: start, high: start };
  for (let step = 0; step < MAX_WIDENINGS && increasing(bracket.low) > 0; step += 1) bracket.low /= 2;
  for (let step = 0; step < MAX_WIDENINGS && increasing(bracket.high) < 0; step += 1) bracket.high *= 2;
  return increasing(bracket.low) <= 0 && increasing(bracket.high) >= 0 ? bracket : null;
}

/** The x > 0 where `increasing` crosses 0, from a bracket grown around `start` and bisected until its
 *  ends are adjacent doubles; null when no sign change is found (or the function is not a number). */
export function rootOfIncreasing(increasing: (x: number) => number, start: number): number | null {
  const bracket = bracketOf(increasing, start);
  if (bracket === null) return null;
  for (let step = 0; step < MAX_BISECTIONS; step += 1) {
    const middle = bracket.low + (bracket.high - bracket.low) / 2;
    if (middle <= bracket.low || middle >= bracket.high) break;
    if (increasing(middle) < 0) bracket.low = middle;
    else bracket.high = middle;
  }
  return Math.abs(increasing(bracket.low)) <= Math.abs(increasing(bracket.high)) ? bracket.low : bracket.high;
}
