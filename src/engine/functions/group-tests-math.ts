/**
 * The p values of KRUSKAL.TEST, LEVENE.TEST, BARTLETT.TEST and TTEST.1SAMP, which Excel and Google
 * Sheets do not have: scipy.stats' kruskal, levene, bartlett and ttest_1samp with their defaults.
 * A statistic scipy answers NaN for (an empty group, no spread to compare) is #DIV/0!, as
 * ANOVA.TEST answers it.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { chiSquareUpper } from "./distribution-families-math";
import { summarize, tTestProbability } from "./distribution-math";
import { midRanks, oneWayAnova, tieTerm } from "./hypothesis-tests-math";
import { sampleMean } from "./sampleMean";
import { computeMedian } from "./statistical-math";
import { scaleExponent, scaledBy, timesPowerOfTwo } from "./pairScale";

type Result = number | SpreadsheetError;

const MIN_GROUPS = 2;
// scipy's levene(center="trimmed") cuts this share from each end of every sorted group.
const TRIM_SHARE = 0.05;

/** The groups divided by one power of two that brings the largest value near 1, when it is far from
 *  1: the statistics below do not change with the scale, and their sums of squares then neither
 *  overflow nor underflow. */
const nearOne = (groups: readonly number[][]): number[][] => {
  const exponent = scaleExponent(groups.flat());
  return groups.map((group) => scaledBy(group, exponent));
};

const tooFewGroups = (groups: readonly number[][]): boolean => groups.length < MIN_GROUPS || groups.some((group) => group.length === 0);

/** Each group's sum of ranks among all the values, ties sharing their mean rank. */
function rankSums(groups: readonly number[][], ranks: readonly number[]): number[] {
  const starts = groups.reduce<number[]>((offsets, group, index) => [...offsets, (offsets[index] ?? 0) + group.length], [0]);
  return groups.map((group, index) => ranks.slice(starts[index], (starts[index] ?? 0) + group.length).reduce((sum, rank) => sum + rank, 0));
}

/** KRUSKAL.TEST: H = 12 / (N(N + 1)) · Σ Rᵢ² / nᵢ − 3(N + 1), divided by the tie correction
 *  1 − Σ (t³ − t) / (N³ − N), against chi-square with k − 1 degrees of freedom. Fewer than two
 *  groups, an empty group, or every value equal: #DIV/0!. */
export function kruskalWallis(groups: number[][]): Result {
  if (tooFewGroups(groups)) return DIV_ZERO_ERROR;
  const all = groups.flat();
  const n = all.length;
  const { ranks, tieSizes } = midRanks(all);
  const correction = 1 - tieTerm(tieSizes) / (n ** 3 - n);
  if (!(correction > 0)) return DIV_ZERO_ERROR;
  const spread = rankSums(groups, ranks).reduce((sum, rankSum, index) => sum + rankSum ** 2 / (groups[index]?.length ?? 1), 0);
  const h = (12 / (n * (n + 1))) * spread - 3 * (n + 1);
  return chiSquareUpper(h / correction, groups.length - 1);
}

export type LeveneCenter = "median" | "mean" | "trimmed";
export const LEVENE_CENTERS: readonly LeveneCenter[] = ["median", "mean", "trimmed"];

/** A group sorted, with the TRIM_SHARE of its values at each end cut off, as scipy's trim_mean cuts it. */
function trimmed(group: readonly number[]): number[] {
  const sorted = group.toSorted((left, right) => left - right);
  const cut = Math.floor(TRIM_SHARE * sorted.length);
  return sorted.slice(cut, sorted.length - cut);
}

const centreOf = (group: number[], center: LeveneCenter): number => {
  if (center === "trimmed") return sampleMean(trimmed(group));
  const median = center === "median" ? computeMedian(group) : sampleMean(group);
  return isSpreadsheetErrorValue(median) ? Number.NaN : median;
};

/** LEVENE.TEST: the one-way analysis of variance of each value's distance from its group's centre
 *  (the median by default, Brown-Forsythe's; the mean, Levene's; or scipy's trimmed mean).
 *  Fewer than two groups, an empty group, or no spread in the distances: #DIV/0!. */
export function levene(groups: number[][], center: LeveneCenter): Result {
  if (tooFewGroups(groups)) return DIV_ZERO_ERROR;
  return oneWayAnova(nearOne(groups).map((group) => group.map((value) => Math.abs(value - centreOf(group, center)))));
}

/** BARTLETT.TEST: ((N − k) ln Sp² − Σ (nᵢ − 1) ln sᵢ²) / (1 + (Σ 1 / (nᵢ − 1) − 1 / (N − k)) / 3(k − 1)),
 *  Sp² the pooled variance, against chi-square with k − 1 degrees of freedom. Fewer than two groups,
 *  a group of fewer than two values, or one that never varies: #DIV/0!. */
export function bartlett(groups: number[][]): Result {
  if (groups.length < MIN_GROUPS || groups.some((group) => group.length < 2)) return DIV_ZERO_ERROR;
  const summaries = nearOne(groups).map(summarize);
  if (summaries.some(({ variance }) => !(variance > 0 && Number.isFinite(variance)))) return DIV_ZERO_ERROR;
  const k = groups.length;
  const within = summaries.reduce((sum, { count }) => sum + count - 1, 0);
  const pooled = summaries.reduce((sum, { count, variance }) => sum + (count - 1) * variance, 0) / within;
  const statistic = within * Math.log(pooled) - summaries.reduce((sum, { count, variance }) => sum + (count - 1) * Math.log(variance), 0);
  const correction = 1 + (summaries.reduce((sum, { count }) => sum + 1 / (count - 1), 0) - 1 / within) / (3 * (k - 1));
  return chiSquareUpper(statistic / correction, k - 1);
}

/** TTEST.1SAMP: Student's t of the mean against mu, t = (x̄ − mu) / (s / √n) with n − 1 degrees of
 *  freedom; one tail is the tail beyond |t|, as T.TEST's. Fewer than two values, or values that
 *  never vary: #DIV/0!, as T.TEST. */
export function oneSampleT(values: number[], mu: number, tails: 1 | 2): Result {
  if (values.length < 2) return DIV_ZERO_ERROR;
  const exponent = scaleExponent(values);
  const { count, mean, variance } = summarize(scaledBy(values, exponent));
  const t = (mean - timesPowerOfTwo(mu, -exponent)) / Math.sqrt(variance / count);
  if (!(variance > 0) || !Number.isFinite(t)) return DIV_ZERO_ERROR;
  return tTestProbability({ t, df: count - 1 }, tails);
}
