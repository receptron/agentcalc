/**
 * PERMUTATION.TEST's rules, as scipy.stats.permutation_test computes them for two independent samples: the
 * null distribution over every way to split the pooled data into groups of the samples' sizes when there are
 * at most `resamples` of them (scipy's exact test, in itertools.combinations order), else over `resamples`
 * random splits; then the p value with scipy's tolerance and, for random splits, its +1 adjustment.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";

export type PairStatistic = (first: number[], second: number[]) => number | SpreadsheetError;
export type Alternative = "two-sided" | "less" | "greater";

/** scipy's relative tolerance for null values equal in theory to the observed one: 100 ulps of 1. */
const TOLERANCE = Number.EPSILON * 100;

/** C(n, k) as a double, exact while it stays below 2^53; `limit + 1` once it passes `limit`. */
export function choose(n: number, k: number, limit: number): number {
  const smaller = Math.min(k, n - k);
  return Array.from({ length: smaller }, (_slot, at) => at).reduce((product, at) => {
    const next = (product * (n - at)) / (at + 1);
    return product > limit ? product : Math.min(next, limit + 1);
  }, 1);
}

/** The next k-combination of 0..n-1 after `current`, in lexicographic order, or null after the last. */
export function nextCombination(current: number[], n: number): number[] | null {
  const k = current.length;
  const at = current.findLastIndex((value, index) => value < n - k + index);
  if (at === -1) return null;
  const start = (current[at] ?? 0) + 1;
  return [...current.slice(0, at), ...Array.from({ length: k - at }, (_slot, offset) => start + offset)];
}

/** The pooled data split by the chosen indices: the chosen ones in index order, then the rest in index order. */
export function splitBy(pooled: readonly number[], chosen: readonly number[]): [number[], number[]] {
  const picked = new Set(chosen);
  return [chosen.map((index) => pooled[index] ?? 0), pooled.filter((_value, index) => !picked.has(index))];
}

/** The statistic of each of the `count` splits into groups of `size` and the rest, in itertools.combinations order. */
export function exactDistribution(pooled: readonly number[], size: number, count: number, statistic: PairStatistic): number[] | SpreadsheetError {
  const state = { chosen: Array.from({ length: size }, (_slot, at) => at) };
  return everyNumber(
    Array.from({ length: count }, () => {
      const [first, second] = splitBy(pooled, state.chosen);
      state.chosen = nextCombination(state.chosen, pooled.length) ?? state.chosen;
      return statistic(first, second);
    }),
  );
}

/** A random split: the pooled data shuffled by Fisher-Yates from `next`, the first `size` and the rest. */
export function randomSplit(pooled: readonly number[], size: number, next: () => number): [number[], number[]] {
  const shuffled = [...pooled];
  shuffled.forEach((_value, from) => {
    const last = shuffled.length - 1 - from;
    const to = Math.floor(next() * (last + 1));
    [shuffled[last], shuffled[to]] = [shuffled[to] ?? 0, shuffled[last] ?? 0];
  });
  return [shuffled.slice(0, size), shuffled.slice(size)];
}

/** The statistic of each of `resamples` random splits from `next`. */
export function randomDistribution(
  pooled: readonly number[],
  size: number,
  resamples: number,
  next: () => number,
  statistic: PairStatistic,
): number[] | SpreadsheetError {
  return everyNumber(Array.from({ length: resamples }, () => statistic(...randomSplit(pooled, size, next))));
}

/** The numbers, or the first error among them. */
function everyNumber(values: readonly (number | SpreadsheetError)[]): number[] | SpreadsheetError {
  return values.find(isSpreadsheetErrorValue) ?? values.filter((value): value is number => typeof value === "number");
}

/** scipy's p value: the share at or beyond the observed value within its tolerance, +1 on both sides when random. */
export function permutationPValue(distribution: readonly number[], observed: number, alternative: Alternative, exact: boolean): number {
  const gamma = Math.abs(TOLERANCE * observed);
  const adjustment = exact ? 0 : 1;
  const share = (count: number): number => (count + adjustment) / (distribution.length + adjustment);
  const less = share(distribution.filter((value) => value <= observed + gamma).length);
  const greater = share(distribution.filter((value) => value >= observed - gamma).length);
  const p = alternative === "less" ? less : alternative === "greater" ? greater : Math.min(less, greater) * 2;
  return Math.min(1, Math.max(0, p));
}
