/**
 * An exact sum, rounded once: Shewchuk's expansion, as Python's math.fsum keeps it. Each value is added
 * into a list of non-overlapping partials, every addition's rounding error kept as a partial of its own, so
 * values that cancel (2^120, 2^60, 5, −2^60, −2^120) or round as they accumulate (1e15 ± 1) lose nothing
 * until the partials are added, largest first, and rounded once. Finite values whose running sums stay finite. Pure.
 */

interface Growing {
  carry: number;
  kept: number[];
}

/** One partial into the carried value: the rounded sum carries on, its rounding error is kept if not 0. */
function absorb({ carry, kept }: Growing, partial: number): Growing {
  const [big, small] = Math.abs(carry) < Math.abs(partial) ? [partial, carry] : [carry, partial];
  const high = big + small;
  const low = small - (high - big);
  return { carry: high, kept: low === 0 ? kept : [...kept, low] };
}

function grow(partials: readonly number[], value: number): number[] {
  const { carry, kept } = partials.reduce(absorb, { carry: value, kept: [] });
  return [...kept, carry];
}

/** The partials added from the largest down until one addition rounds; where the rest lies on the same
 *  side as that rounding, a sum exactly halfway is moved to the side the exact value is on, as math.fsum does. */
function settle(partials: readonly number[], at: number, high: number): number {
  const next = partials[at];
  if (next === undefined) return high;
  const sum = high + next;
  const low = next - (sum - high);
  if (low === 0) return settle(partials, at - 1, sum);
  const below = partials[at - 1] ?? 0;
  if (Math.sign(below) !== Math.sign(low)) return sum;
  const doubled = low * 2;
  const nudged = sum + doubled;
  return nudged - sum === doubled ? nudged : sum;
}

export function compensatedSum(values: readonly number[]): number {
  const partials = values.reduce(grow, []);
  return settle(partials, partials.length - 2, partials.at(-1) ?? 0);
}
