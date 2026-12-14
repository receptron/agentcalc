/**
 * Exact summation of doubles: Shewchuk's non-overlapping partials (Shewchuk 1997, "Adaptive Precision
 * Floating-Point Arithmetic and Fast Robust Geometric Predicates"), rounded once at the end, ties to even, as
 * Python's math.fsum rounds them. Pure.
 */

/** p and q as their sum's double and its rounding error, exactly (Knuth's TwoSum). */
export function twoSum(p: number, q: number): [number, number] {
  const sum = p + q;
  const back = sum - p;
  return [sum, p - (sum - back) + (q - back)];
}

/** Partials, smallest first, with value added exactly: each addition's rounding is kept as a further partial,
 *  so no residual is lost however the larger terms cancel. Once the sum passes the number range it is that
 *  infinity (or NaN) alone, so the partials stop growing. */
export function withValue(partials: readonly number[], value: number): number[] {
  const top = partials.at(-1) ?? 0;
  if (!Number.isFinite(top)) return [top + value];
  const kept: number[] = [];
  const carried = partials.reduce((sum, partial) => {
    const [high, low] = twoSum(sum, partial);
    if (low !== 0) kept.push(low);
    return high;
  }, value);
  return Number.isFinite(carried) ? [...kept, carried] : [carried];
}

/** The double nearest the partials' exact sum: added from the largest down until an addition rounds, then
 *  that rounding error checked against the next partial, which can tip a half-way case the other way. */
export function roundedSum(partials: readonly number[]): number {
  const state = { high: partials.at(-1) ?? 0, low: 0, index: partials.length - 2 };
  while (state.index >= 0 && state.low === 0) {
    [state.high, state.low] = twoSum(state.high, partials[state.index] ?? 0);
    state.index -= 1;
  }
  const next = partials[state.index] ?? 0;
  if (state.index < 0 || next === 0 || Math.sign(state.low) !== Math.sign(next)) return state.high;
  const doubled = state.low * 2;
  const nudged = state.high + doubled;
  return nudged - state.high === doubled ? nudged : state.high;
}

/** The partials of values' exact sum. */
export const exactPartials = (values: readonly number[]): number[] => values.reduce<number[]>(withValue, []);

/** The partial sums of values, each the double nearest the exact sum so far. As with Python's math.fsum, an
 *  addition may pass the largest number on the way where the exact sum does not (a sum within a rounding of
 *  it); the series rules scale such terms by a power of two first (overflowingSum), so they never meet it. */
export function exactPartialSums(values: readonly number[]): number[] {
  const state: { partials: number[] } = { partials: [] };
  return values.map((value) => {
    state.partials = withValue(state.partials, value);
    return roundedSum(state.partials);
  });
}
