/**
 * The statistics and p values of KRUSKAL.TEST, LEVENE.TEST, BARTLETT.TEST and TTEST.1SAMP, which Excel
 * and Google Sheets do not have: scipy.stats' kruskal, levene, bartlett and ttest_1samp with their defaults.
 * A statistic scipy answers NaN for (an empty group, no spread to compare) is #DIV/0!, as
 * ANOVA.TEST answers it.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { chiSquareUpper } from "./distribution-families-math";
import { summarize } from "./distribution-math";
import { midRanks, oneWayAnovaTest, tieTerm } from "./hypothesis-tests-math";
import { sampleMean } from "./sampleMean";
import { computeMedian } from "./statistical-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";
import type { TestOutcome } from "./testResult";
import { tTailProbability, type TTail } from "./tTails";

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
  const starts = groups.map((_, index) => groups.slice(0, index).reduce((sum, earlier) => sum + earlier.length, 0));
  return groups.map((group, index) => ranks.slice(starts[index], (starts[index] ?? 0) + group.length).reduce((sum, rank) => sum + rank, 0));
}

/** KRUSKAL.TEST: H = 12 / (N(N + 1)) · Σ Rᵢ² / nᵢ − 3(N + 1), divided by the tie correction
 *  1 − Σ (t³ − t) / (N³ − N), against chi-square with k − 1 degrees of freedom. Fewer than two
 *  groups, an empty group, or every value equal: #DIV/0!. */
export function kruskalWallis(groups: number[][]): TestOutcome {
  if (tooFewGroups(groups)) return DIV_ZERO_ERROR;
  const all = groups.flat();
  const n = all.length;
  const { ranks, tieSizes } = midRanks(all);
  const correction = 1 - tieTerm(tieSizes) / (n ** 3 - n);
  if (!(correction > 0)) return DIV_ZERO_ERROR;
  const spread = rankSums(groups, ranks).reduce((sum, rankSum, index) => sum + rankSum ** 2 / (groups[index]?.length ?? 1), 0);
  const h = (12 / (n * (n + 1))) * spread - 3 * (n + 1);
  return { statistic: h / correction, pvalue: chiSquareUpper(h / correction, groups.length - 1) };
}

export type LeveneCenter = "median" | "mean" | "trimmed";
export const LEVENE_CENTERS: readonly LeveneCenter[] = ["median", "mean", "trimmed"];

/** A group sorted, with the TRIM_SHARE of its values at each end cut off, as scipy's trim_mean cuts it. */
function trimmed(group: readonly number[]): number[] {
  const sorted = group.toSorted((left, right) => left - right);
  const cut = Math.floor(TRIM_SHARE * sorted.length);
  return sorted.slice(cut, sorted.length - cut);
}

export const centreOf = (group: number[], center: LeveneCenter): number => {
  if (center === "trimmed") return sampleMean(trimmed(group));
  const median = center === "median" ? computeMedian(group) : sampleMean(group);
  return isSpreadsheetErrorValue(median) ? Number.NaN : median;
};

const allEqual = (values: readonly number[]): boolean => values.every((value) => value === values[0]);

/** LEVENE.TEST: the one-way analysis of variance of each value's distance from its group's centre
 *  (the median by default, Brown-Forsythe's; the mean, Levene's; or scipy's trimmed mean).
 *  Fewer than two groups, an empty group, or no spread in the distances: #DIV/0!. Distances that
 *  vary between the groups but within none make the F infinite and p 0, as scipy. */
export function levene(groups: number[][], center: LeveneCenter): TestOutcome {
  if (tooFewGroups(groups)) return DIV_ZERO_ERROR;
  const distances = nearOne(groups).map((group) => group.map((value) => Math.abs(value - centreOf(group, center))));
  const outcome = oneWayAnovaTest(distances);
  return outcome === DIV_ZERO_ERROR && !allEqual(distances.map(sampleMean)) ? { statistic: Infinity, pvalue: 0 } : outcome;
}

interface Spread {
  count: number;
  /** ln of the sample variance over a power of four shared by the groups, −∞ for a group that never varies. */
  logVariance: number;
}

/** Each group's size and log variance, each group brought near 1 on its own so that groups of very
 *  different sizes keep their digits side by side; the logs are taken over the largest group's
 *  power, which the statistic does not change with. */
function spreadsOf(groups: readonly number[][]): Spread[] {
  const exponents = groups.map(scaleExponent);
  const shared = Math.max(...exponents);
  return groups.map((group, index) => {
    const exponent = exponents[index] ?? 0;
    const { count, variance } = summarize(scaledBy(group, exponent));
    return { count, logVariance: Math.log(variance) + 2 * (exponent - shared) * Math.LN2 };
  });
}

/** ln Sp² = ln(Σ (nᵢ − 1) sᵢ² / (N − k)), summed relative to the largest variance; −∞ when none varies. */
function pooledLogVariance(spreads: readonly Spread[], within: number): number {
  const largest = Math.max(...spreads.map(({ logVariance }) => logVariance));
  if (largest === -Infinity) return largest;
  const relative = spreads.reduce((sum, { count, logVariance }) => sum + (count - 1) * Math.exp(logVariance - largest), 0);
  return largest + Math.log(relative / within);
}

/** BARTLETT.TEST: ((N − k) ln Sp² − Σ (nᵢ − 1) ln sᵢ²) / (1 + (Σ 1 / (nᵢ − 1) − 1 / (N − k)) / 3(k − 1)),
 *  Sp² the pooled variance, against chi-square with k − 1 degrees of freedom. Fewer than two groups,
 *  a group of fewer than two values, or none that varies: #DIV/0!. Some group that never varies
 *  while another does makes the statistic infinite (its log variance −∞) and p 0, as scipy. */
export function bartlett(groups: number[][]): TestOutcome {
  if (groups.length < MIN_GROUPS || groups.some((group) => group.length < 2)) return DIV_ZERO_ERROR;
  const spreads = spreadsOf(groups);
  const k = groups.length;
  const within = spreads.reduce((sum, { count }) => sum + count - 1, 0);
  const logPooled = pooledLogVariance(spreads, within);
  if (!Number.isFinite(logPooled)) return DIV_ZERO_ERROR;
  const statistic = within * logPooled - spreads.reduce((sum, { count, logVariance }) => sum + (count - 1) * logVariance, 0);
  const correction = 1 + (spreads.reduce((sum, { count }) => sum + 1 / (count - 1), 0) - 1 / within) / (3 * (k - 1));
  return { statistic: statistic / correction, pvalue: chiSquareUpper(statistic / correction, k - 1) };
}

/** TTEST.1SAMP: Student's t of the mean against mu, t = (x̄ − mu) / (s / √n) with n − 1 degrees of
 *  freedom, and the tail `tail` names (tTails.ts). Fewer than two values, or values that never vary:
 *  #DIV/0!, as T.TEST. A difference past the largest number makes t infinite, and p 0, as scipy. */
export function oneSampleT(values: number[], mu: number, tail: TTail): TestOutcome {
  if (values.length < 2) return DIV_ZERO_ERROR;
  const exponent = scaleExponent(values);
  const { count, mean, variance } = summarize(scaledBy(values, exponent));
  const t = (mean - timesPowerOfTwo(mu, -exponent)) / Math.sqrt(variance / count);
  if (!(variance > 0)) return DIV_ZERO_ERROR;
  return { statistic: t, pvalue: tTailProbability({ t, df: count - 1 }, tail), df: count - 1 };
}
