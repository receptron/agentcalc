/**
 * PADJUST's rules: p-values adjusted for multiple comparisons as statsmodels' `multipletests`
 * computes them (Bonferroni, Holm, Benjamini-Hochberg), in its arithmetic. Pure.
 */

export type AdjustMethod = "bonferroni" | "holm" | "bh";

const METHODS: ReadonlyMap<string, AdjustMethod> = new Map([
  ["bonferroni", "bonferroni"],
  ["holm", "holm"],
  ["bh", "bh"],
  ["fdr_bh", "bh"],
]);

export const DEFAULT_METHOD: AdjustMethod = "holm";

/** The method a name gives, in any case, or null for a name that is none. */
export const adjustMethod = (name: string): AdjustMethod | null => METHODS.get(name.toLowerCase()) ?? null;

const capped = (value: number): number => Math.min(value, 1);

/** Each value replaced by the extreme `pick` finds among it and those before it. */
function running(values: readonly number[], pick: (left: number, right: number) => number): number[] {
  const state = { extreme: Number.NaN };
  return values.map((value) => {
    state.extreme = Number.isNaN(state.extreme) ? value : pick(state.extreme, value);
    return state.extreme;
  });
}

/** Each value raised to the largest at or before it. */
const runningMaximum = (values: readonly number[]): number[] => running(values, Math.max);

/** Each value lowered to the smallest at or after it. */
const runningMinimumFromEnd = (values: readonly number[]): number[] => running(values.toReversed(), Math.min).toReversed();

/** Holm over p-values sorted ascending: (m − i)·p(i) for 0-based i, made non-decreasing. */
const holmSorted = (sorted: readonly number[]): number[] => runningMaximum(sorted.map((p, index) => p * (sorted.length - index)));

/** Benjamini-Hochberg over p-values sorted ascending: p(i) / ((i + 1)/m), made non-decreasing from the end. */
const bhSorted = (sorted: readonly number[]): number[] => runningMinimumFromEnd(sorted.map((p, index) => p / ((index + 1) / sorted.length)));

/** The step-wise adjustment, worked on the p-values in ascending order and put back in theirs. */
function stepwise(pValues: readonly number[], adjustSorted: (sorted: readonly number[]) => number[]): number[] {
  const order = pValues.map((_, index) => index).toSorted((left, right) => (pValues[left] ?? 0) - (pValues[right] ?? 0));
  const adjusted = adjustSorted(order.map((index) => pValues[index] ?? 0));
  const rankOf = new Map(order.map((index, rank) => [index, rank]));
  return pValues.map((_, index) => adjusted[rankOf.get(index) ?? 0] ?? 0);
}

/** PADJUST: each p-value adjusted for there being as many tests as p-values, capped at 1. */
export function adjustedPValues(pValues: readonly number[], method: AdjustMethod): number[] {
  if (method === "bonferroni") return pValues.map((p) => capped(p * pValues.length));
  return stepwise(pValues, method === "holm" ? holmSorted : bhSorted).map(capped);
}
