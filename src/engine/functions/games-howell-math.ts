/**
 * GAMESHOWELL.TEST's rule: the Games-Howell test of every pair of groups, which drops ANOVA's equal
 * variances, laid out as pingouin's pairwise_gameshowell: each pair's means, their difference, its
 * standard error from the unpooled variances, T, Welch's degrees of freedom and the p value from the
 * studentized range distribution at √2·|T|. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, finiteOrNum, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { compensatedSum } from "./compensatedSum";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";
import { studentizedRangeUpper } from "./studentized-range-math";
import { pairsOf } from "./tukey-hsd-math";

const MIN_GROUPS = 2;
const GAMES_HOWELL_HEADER: CellValue[] = ["A", "B", "mean_A", "mean_B", "diff", "se", "T", "df", "pval"];

/** One group's count, mean and the standard error of that mean. */
interface GroupStatistics {
  count: number;
  mean: number;
  error: number;
}

/** Summed at the group's own power-of-two scale, exactly, so that neither its size nor cancellation
 *  costs digits; the mean and its error, multiplied back, are as representable as the values. A group of
 *  one value repeated is that value with no error, which dividing its rounded sum would not give back. */
function groupStatistics(values: readonly number[]): GroupStatistics {
  const first = values[0] ?? 0;
  if (values.every((value) => value === first)) return { count: values.length, mean: first, error: 0 };
  const exponent = scaleExponent(values);
  const scaled = scaledBy(values, exponent);
  const mean = compensatedSum(scaled) / scaled.length;
  const squares = compensatedSum(scaled.map((value) => (value - mean) ** 2));
  const error = Math.sqrt(squares / (values.length - 1) / values.length);
  return { count: values.length, mean: timesPowerOfTwo(mean, exponent), error: timesPowerOfTwo(error, exponent) };
}

/** Welch's degrees of freedom from the two standard errors, each divided by the larger before squaring. */
function welchDegrees(first: GroupStatistics, second: GroupStatistics): number {
  const larger = Math.max(first.error, second.error);
  const [w1, w2] = [(first.error / larger) ** 2, (second.error / larger) ** 2];
  return (w1 + w2) ** 2 / (w1 ** 2 / (first.count - 1) + w2 ** 2 / (second.count - 1));
}

/** diff, se, T, df and pval of one pair, T from the halves of the means and errors so that a difference or
 *  an error past the largest number (#NUM! in its cell) still divides. No error to divide by: #DIV/0! from
 *  T on. A T past the largest number is infinite, #NUM!, and its p 0. */
function pairTest(first: GroupStatistics, second: GroupStatistics, groups: number): CellValue[] {
  const halfDifference = first.mean / 2 - second.mean / 2;
  const halfSe = Math.hypot(first.error / 2, second.error / 2);
  const [difference, se] = [finiteOrNum(2 * halfDifference), finiteOrNum(2 * halfSe)];
  if (!(halfSe > 0)) return [difference, se, DIV_ZERO_ERROR, DIV_ZERO_ERROR, DIV_ZERO_ERROR];
  const t = halfDifference / halfSe;
  const df = welchDegrees(first, second);
  if (!Number.isFinite(t)) return [difference, se, NUM_ERROR, df, 0];
  return [difference, se, t, df, studentizedRangeUpper(Math.SQRT2 * Math.abs(t), groups, df)];
}

/** One row: groups i + 1 and j + 1, their means, then the pair's test. */
function pairRow([i, j]: [number, number], groups: readonly GroupStatistics[]): CellValue[] {
  const [first, second] = [groups[i], groups[j]];
  if (first === undefined || second === undefined) return [];
  return [i + 1, j + 1, first.mean, second.mean, ...pairTest(first, second, groups.length)];
}

/** GAMESHOWELL.TEST: a header, then one row per pair of groups. Fewer than two groups, or a group of
 *  fewer than two values: #DIV/0!. */
export function gamesHowell(samples: number[][]): CellValue[][] | SpreadsheetError {
  if (samples.length < MIN_GROUPS || samples.some((group) => group.length < 2)) return DIV_ZERO_ERROR;
  const groups = samples.map(groupStatistics);
  return [GAMES_HOWELL_HEADER, ...pairsOf(groups.length).map((pair) => pairRow(pair, groups))];
}
