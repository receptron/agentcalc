/**
 * PADJUST's local false discovery rate, as statsmodels' `local_fdr_correction`: the Grenander estimate of
 * the p-values' density (the left slopes of the least concave majorant of their empirical distribution),
 * and π₀ / density capped at 1. Pure.
 */

/** A stretch of the majorant: the distinct p-values it spans pooled into one slope, count / (n · width). */
interface Stretch {
  readonly count: number;
  readonly width: number;
  readonly members: number;
}

const joined = (left: Stretch, right: Stretch): Stretch => ({
  count: left.count + right.count,
  width: left.width + right.width,
  members: left.members + right.members,
});

/** Whether `left`'s slope is at most `right`'s, compared crosswise so that a tiny width cannot overflow a slope. */
const notSteeper = (left: Stretch, right: Stretch): boolean => left.count * right.width <= right.count * left.width;

/** Adds `stretch` to the right end, pooling it with stretches to its left until the slopes fall from left to right. */
function appendDecreasing(stretches: Stretch[], stretch: Stretch): Stretch[] {
  const state = { pooled: stretch, top: stretches.at(-1) };
  while (state.top !== undefined && notSteeper(state.top, state.pooled)) {
    stretches.pop();
    state.pooled = joined(state.top, state.pooled);
    state.top = stretches.at(-1);
  }
  stretches.push(state.pooled);
  return stretches;
}

/** How many times each value occurs, the values in ascending order. */
function tally(values: readonly number[]): [number, number][] {
  const counts = new Map<number, number>();
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
  return [...counts.entries()].toSorted(([left], [right]) => left - right);
}

/** Each distinct positive p-value's stretch of the majorant, its width measured from the distinct value below it (or from 0). */
function majorantStretches(positive: readonly [number, number][]): Stretch[] {
  const initial = positive.map(([p, count], index): Stretch => ({ count, width: p - (positive[index - 1]?.[0] ?? 0), members: 1 }));
  return initial.reduce<Stretch[]>(appendDecreasing, []);
}

/** π₀ · width · n / count, n / count applied to the larger factor first so that only the last product can fall below the normal doubles. */
function stretchLfdr(stretch: Stretch, tests: number, nullShare: number): number {
  const perCount = tests / stretch.count;
  const [larger, smaller] = nullShare >= stretch.width ? [nullShare, stretch.width] : [stretch.width, nullShare];
  return Math.min(1, larger * perCount * smaller);
}

/** Each distinct positive p-value with its local FDR, raised to the largest before it: the exact values rise, and rounding nearly equal slopes can reverse two by a unit. */
function lfdrByValue(positive: readonly [number, number][], tests: number, nullShare: number): Map<number, number> {
  const state = { highest: 0 };
  const perValue = majorantStretches(positive).flatMap((stretch) => {
    state.highest = Math.max(state.highest, stretchLfdr(stretch, tests, nullShare));
    return Array.from({ length: stretch.members }, () => state.highest);
  });
  return new Map(positive.map(([p], index) => [p, perValue[index] ?? 1]));
}

/**
 * The local FDR of each p-value among `pValues` (all in [0, 1]), in their order. statsmodels refuses a
 * p-value of 0; here it answers 0 and counts toward n, and only the positive p-values enter the fit.
 */
export function localFdr(pValues: readonly number[], nullShare: number): number[] {
  const positive = tally(pValues.filter((p) => p > 0));
  const byValue = lfdrByValue(positive, pValues.length, nullShare);
  return pValues.map((p) => (p > 0 ? (byValue.get(p) ?? 1) : 0));
}

/** The names PADJUST takes the local FDR by, in lower case. */
const LOCAL_FDR_NAMES: ReadonlySet<string> = new Set(["lfdr", "local_fdr"]);

/** Whether a method name, in any case, asks for the local FDR. */
export const isLocalFdrName = (name: string): boolean => LOCAL_FDR_NAMES.has(name.toLowerCase());

/** statsmodels' default π₀, the conservative share of true nulls: all of them. */
export const DEFAULT_NULL_SHARE = 1;
