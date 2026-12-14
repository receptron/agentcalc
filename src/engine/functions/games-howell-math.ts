/**
 * GAMESHOWELL.TEST's rule: the Games-Howell test of every pair of groups, which drops ANOVA's equal
 * variances, laid out as pingouin's pairwise_gameshowell: each pair's means, their difference, its
 * standard error from the unpooled variances, T, Welch's degrees of freedom and the p value from the
 * studentized range distribution at √2·|T|. Every cell but the p value is worked out exactly (exactMoments.ts)
 * and rounded once. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, finiteOrNum, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { exactMoments, unitsRoot, unitsValue, type ExactMoments } from "./exactMoments";
import { nearestOf, nearestRootOf, over, plus, ratio, times, type Rational } from "./exactRational";
import { studentizedRangeUpperAtRootTwo } from "./studentized-range-math";
import { pairsOf } from "./tukey-hsd-math";

const MIN_GROUPS = 2;
const GAMES_HOWELL_HEADER: CellValue[] = ["A", "B", "mean_A", "mean_B", "diff", "se", "T", "df", "pval"];

/** The exact difference of two means, in units. */
const meanDifference = (first: ExactMoments, second: ExactMoments): Rational => plus(first.mean, times(ratio(-1n, 1n), second.mean));

/** Welch's degrees of freedom, (V1 + V2)² / (V1²/(n1 − 1) + V2²/(n2 − 1)), exactly. */
function welchDegrees(first: ExactMoments, second: ExactMoments, variance: Rational): Rational {
  const share = (group: ExactMoments): Rational => over(times(group.meanVariance, group.meanVariance), ratio(group.count - 1n, 1n));
  return over(times(variance, variance), plus(share(first), share(second)));
}

/** |T| = |D| / √V, as the double nearest √(D² / V). */
const statisticSize = (difference: Rational, variance: Rational): number => nearestRootOf(over(times(difference, difference), variance), 0);

/** diff, se, T, df and pval of one pair, each from exact rationals and rounded once where shown: a
 *  difference, error or T past the largest number is #NUM! in its cell. No error to divide by: #DIV/0!
 *  from T on. T #NUM! has p 0. */
function pairTest(first: ExactMoments, second: ExactMoments, groups: number): CellValue[] {
  const [difference, variance] = [meanDifference(first, second), plus(first.meanVariance, second.meanVariance)];
  const cells = [finiteOrNum(unitsValue(difference)), finiteOrNum(unitsRoot(variance))];
  if (variance.numerator === 0n) return [...cells, DIV_ZERO_ERROR, DIV_ZERO_ERROR, DIV_ZERO_ERROR];
  const size = statisticSize(difference, variance);
  const df = nearestOf(welchDegrees(first, second, variance), 0);
  if (!Number.isFinite(size)) return [...cells, NUM_ERROR, df, 0];
  const t = difference.numerator < 0n ? -size : size;
  return [...cells, t, df, studentizedRangeUpperAtRootTwo(size, groups, df)];
}

/** One row: groups i + 1 and j + 1, their means, then the pair's test. */
function pairRow([i, j]: [number, number], groups: readonly ExactMoments[]): CellValue[] {
  const [first, second] = [groups[i], groups[j]];
  if (first === undefined || second === undefined) return [];
  return [i + 1, j + 1, unitsValue(first.mean), unitsValue(second.mean), ...pairTest(first, second, groups.length)];
}

/** GAMESHOWELL.TEST: a header, then one row per pair of groups. Fewer than two groups, or a group of
 *  fewer than two values: #DIV/0!. */
export function gamesHowell(samples: number[][]): CellValue[][] | SpreadsheetError {
  if (samples.length < MIN_GROUPS || samples.some((group) => group.length < 2)) return DIV_ZERO_ERROR;
  const groups = samples.map(exactMoments);
  return [GAMES_HOWELL_HEADER, ...pairsOf(groups.length).map((pair) => pairRow(pair, groups))];
}
