/**
 * Rank tests of scale, as scipy.stats' fligner, mood and ansari with their defaults. Ranks are mid-ranks
 * (ties share their mean). A test scipy answers NaN for (an empty sample, nothing to rank against, no
 * spread) is #DIV/0!.
 */

import { DIV_ZERO_ERROR } from "../spreadsheet-errors";
import { chiSquareUpper } from "./distribution-families-math";
import { normalQuantile } from "./distribution-math";
import type { FisherAlternative } from "./fisher-exact-math";
import { centreOf, type LeveneCenter } from "./group-tests-math";
import { midRanks } from "./hypothesis-tests-math";
import { zTail } from "./proportion-tests-math";
import { sampleMean } from "./sampleMean";
import type { TestOutcome } from "./testResult";

const MIN_GROUPS = 2;
// scipy's ansari(method="auto") counts the exact null distribution while both samples stay below this.
const ANSARI_EXACT_LIMIT = 55;
// Mood's variance and Mielke's tie term divide by these.
const MOOD_DIVISOR = 180;
const MOMENT_DIVISOR = 12;

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
const hasTies = (tieSizes: readonly number[]): boolean => tieSizes.some((size) => size > 1);

/** Each group's slice of values laid end to end. */
const slices = <T>(values: readonly T[], groups: readonly (readonly number[])[]): T[][] =>
  groups.map((group, index) => {
    const start = groups.slice(0, index).reduce((sum, earlier) => sum + earlier.length, 0);
    return values.slice(start, start + group.length);
  });

function sampleVariance(values: readonly number[]): number {
  const mean = sampleMean([...values]);
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
}

/** FLIGNER.TEST: the Fligner-Killeen statistic Σ nᵢ (āᵢ − ā)² / s², each aⱼ the normal score of its
 *  distance from its group's centre, against χ² with k − 1 degrees of freedom. */
export function fligner(groups: number[][], center: LeveneCenter): TestOutcome {
  if (groups.length < MIN_GROUPS || groups.some((group) => group.length === 0)) return DIV_ZERO_ERROR;
  const distances = groups.flatMap((group) => group.map((value) => Math.abs(value - centreOf(group, center))));
  const total = distances.length;
  const scores = midRanks(distances).ranks.map((rank) => normalQuantile(rank / (2 * (total + 1)) + 0.5));
  const [mean, variance] = [sampleMean(scores), sampleVariance(scores)];
  const between = slices(scores, groups).reduce((sum, group) => sum + group.length * (sampleMean(group) - mean) ** 2, 0);
  const statistic = between / variance;
  return Number.isFinite(statistic) ? { statistic, pvalue: chiSquareUpper(statistic, groups.length - 1) } : DIV_ZERO_ERROR;
}

/** Mood's T without ties: Σ over x of (rank − (N + 1)/2)², as a z. */
function moodWithoutTies(ranks: readonly number[], m: number, n: number): number {
  const total = m + n;
  const statistic = sumOf(ranks.slice(0, m).map((rank) => (rank - (total + 1) / 2) ** 2));
  const variance = (m * n * (total + 1) * (total + 2) * (total - 2)) / MOOD_DIVISOR;
  return (statistic - (m * (total * total - 1)) / MOMENT_DIVISOR) / Math.sqrt(variance);
}

interface TieGroup {
  size: number;
  /** The positions before the group, and how many of its values come from x. */
  before: number;
  fromX: number;
}

/** The sorted pooled values' groups of equal values. */
function tieGroups(x: readonly number[], y: readonly number[]): TieGroup[] {
  const pooled = [...x.map((value) => ({ value, fromX: 1 })), ...y.map((value) => ({ value, fromX: 0 }))].toSorted((a, b) => a.value - b.value);
  const starts = pooled.flatMap((entry, position) => (position === 0 || entry.value !== pooled[position - 1]?.value ? [position] : []));
  return starts.map((start, group) => {
    const members = pooled.slice(start, starts[group + 1] ?? pooled.length);
    return { size: members.length, before: start, fromX: sumOf(members.map((member) => member.fromX)) };
  });
}

/** Mood's T with ties, as Mielke: each tie group scores the mean of (I − (N + 1)/2)² over its positions. */
function moodWithTies(x: readonly number[], y: readonly number[]): number {
  const [m, n] = [x.length, y.length];
  const total = m + n;
  const centre = (total + 1) / 2;
  const groups = tieGroups(x, y);
  const phi = (group: TieGroup): number => sumOf(Array.from({ length: group.size }, (_, step) => (group.before + step + 1 - centre) ** 2)) / group.size;
  const statistic = sumOf(groups.map((group) => group.fromX * phi(group)));
  const tieSum = sumOf(groups.map(({ size, before }) => size * (size ** 2 - 1) * (size ** 2 - 4 + 15 * (total - 2 * before - size) ** 2)));
  const variance = (m * n * (total + 1) * (total ** 2 - 4)) / MOOD_DIVISOR - ((m * n) / (MOOD_DIVISOR * total * (total - 1))) * tieSum;
  return (statistic - (m * (total * total - 1)) / MOMENT_DIVISOR) / Math.sqrt(variance);
}

/** MOOD.TEST: Mood's squared-rank test of scale as a normal z. Fewer than three values in all, or an
 *  empty sample: #DIV/0!. */
export function mood(x: number[], y: number[], alternative: FisherAlternative): TestOutcome {
  const [m, n] = [x.length, y.length];
  if (m === 0 || n === 0 || m + n < 3) return DIV_ZERO_ERROR;
  const { ranks, tieSizes } = midRanks([...x, ...y]);
  const z = hasTies(tieSizes) ? moodWithTies(x, y) : moodWithoutTies(ranks, m, n);
  return Number.isFinite(z) ? { statistic: z, pvalue: zTail(z, alternative) } : DIV_ZERO_ERROR;
}

/** The number of ways x's n values can take positions whose symmetric ranks min(i, N + 1 − i) sum to
 *  each total, out of N positions (as doubles: their ratios keep every digit the p value needs). */
function ansariCounts(n: number, total: number): number[] {
  const symmetric = Array.from({ length: total }, (_, index) => Math.min(index + 1, total - index));
  const largest = sumOf(symmetric.toSorted((a, b) => b - a).slice(0, n));
  const counts = Array.from({ length: n + 1 }, (_, chosen) => Array.from({ length: largest + 1 }, (_cell, sum): number => (chosen === 0 && sum === 0 ? 1 : 0)));
  symmetric.forEach((rank) => {
    for (let chosen = n; chosen >= 1; chosen -= 1) {
      const [row, below] = [counts[chosen] ?? [], counts[chosen - 1] ?? []];
      for (let sum = largest; sum >= rank; sum -= 1) row[sum] = (row[sum] ?? 0) + (below[sum - rank] ?? 0);
    }
  });
  return counts[n] ?? [];
}

/** The exact p value of AB under the alternative: "greater" P(≤ AB), "less" P(≥ AB), else twice the smaller. */
function ansariExact(statistic: number, n: number, total: number, alternative: FisherAlternative): number {
  const counts = ansariCounts(n, total);
  const all = sumOf(counts);
  const atMost = sumOf(counts.slice(0, statistic + 1)) / all;
  const atLeast = sumOf(counts.slice(statistic)) / all;
  if (alternative === "greater") return atMost;
  return alternative === "less" ? atLeast : Math.min(1, 2 * Math.min(atMost, atLeast));
}

/** AB's normal z: (E − AB) / σ, σ with scipy's tie correction when values tie. */
function ansariZ(symmetric: readonly number[], statistic: number, n: number, m: number, ties: boolean): number {
  const total = n + m;
  const odd = total % 2 === 1;
  const mean = odd ? (n * (total + 1) ** 2) / 4 / total : (n * (total + 2)) / 4;
  const squares = sumOf(symmetric.map((rank) => rank ** 2));
  const tied = odd
    ? (m * n * (16 * total * squares - (total + 1) ** 4)) / (16 * total ** 2 * (total - 1))
    : (m * n * (16 * squares - total * (total + 2) ** 2)) / (16 * total * (total - 1));
  const plain = odd ? (n * m * (total + 1) * (3 + total ** 2)) / (48 * total ** 2) : (m * n * (total + 2) * (total - 2)) / 48 / (total - 1);
  return (mean - statistic) / Math.sqrt(ties ? tied : plain);
}

/** ANSARI.TEST: AB, the sum of x's symmetric ranks, exact while both samples have fewer than 55 values
 *  and nothing ties, normal otherwise. An empty sample: #DIV/0!. */
export function ansari(x: number[], y: number[], alternative: FisherAlternative): TestOutcome {
  const [n, m] = [x.length, y.length];
  if (n === 0 || m === 0) return DIV_ZERO_ERROR;
  const total = n + m;
  const { ranks, tieSizes } = midRanks([...x, ...y]);
  const symmetric = ranks.map((rank) => Math.min(rank, total - rank + 1));
  const statistic = sumOf(symmetric.slice(0, n));
  const ties = hasTies(tieSizes);
  if (n < ANSARI_EXACT_LIMIT && m < ANSARI_EXACT_LIMIT && !ties) return { statistic, pvalue: ansariExact(statistic, n, total, alternative) };
  const z = ansariZ(symmetric, statistic, n, m, ties);
  return Number.isFinite(z) ? { statistic, pvalue: zTail(z, alternative) } : DIV_ZERO_ERROR;
}
