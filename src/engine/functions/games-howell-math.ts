/**
 * GAMESHOWELL.TEST's rule: the Games-Howell test of every pair of groups, which drops ANOVA's equal
 * variances, laid out as pingouin's pairwise_gameshowell: each pair's means, their difference, its
 * standard error from the unpooled variances, T, Welch's degrees of freedom and the p value from the
 * studentized range distribution at √2·|T|. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, finiteOrNum, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { compensatedSum } from "./compensatedSum";
import { timesPowerOfTwo } from "./scaledNumber";
import { studentizedRangeUpperAtRootTwo } from "./studentized-range-math";
import { pairsOf } from "./tukey-hsd-math";

const MIN_GROUPS = 2;
// 2^SMALLEST_NORMAL_EXPONENT is the smallest normal number; a value below it rounds when divided.
const SMALLEST_NORMAL_EXPONENT = -1022;
const GAMES_HOWELL_HEADER: CellValue[] = ["A", "B", "mean_A", "mean_B", "diff", "se", "T", "df", "pval"];

/** One group's count and mean, and the standard error of that mean as scaledError × 2^exponent, kept
 *  apart so that an error below the smallest number still divides. */
interface GroupStatistics {
  count: number;
  mean: number;
  scaledError: number;
  exponent: number;
}

/** The exact sum divided, then corrected by the exact remainder of the values less that many copies of
 *  it: the mean to within a rounding, past 2^53 too. */
function refinedMean(values: readonly number[]): number {
  const rough = compensatedSum(values) / values.length;
  const remainder = compensatedSum([...values, ...values.map(() => -rough)]);
  return rough + remainder / values.length;
}

/** The mean of the values as they are, so that small ones beside cancelling large ones count. Where a
 *  running sum would pass the largest number, the large values are divided by a power of two above four
 *  times their count, which is exact for them, and the small ones, which that would round, are summed
 *  apart as they are. */
function meanOf(values: readonly number[]): number {
  const plain = refinedMean(values);
  if (Number.isFinite(plain)) return plain;
  const shrink = Math.ceil(Math.log2(values.length)) + 2;
  const isLarge = (value: number): boolean => Math.abs(value) >= 2 ** (SMALLEST_NORMAL_EXPONENT + shrink);
  const large = values.map((value) => (isLarge(value) ? timesPowerOfTwo(value, -shrink) : 0));
  const small = values.filter((value) => !isLarge(value));
  return timesPowerOfTwo(refinedMean(large), shrink) + compensatedSum(small) / values.length;
}

/** The binary exponent of the largest magnitude, which brings the values near 1, the smallest numbers too. */
function exponentOf(values: readonly number[]): number {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return largest > 0 ? Math.floor(Math.log2(largest)) : 0;
}

/** The sum of squared deviations at the group's scale, both sums exact, less the square of the deviations'
 *  sum over the count, which takes out what a rounded mean adds (the corrected two-pass sum). */
function scaledSquares(values: readonly number[], mean: number, exponent: number): number {
  const scaledMean = timesPowerOfTwo(mean, -exponent);
  const deviations = values.map((value) => timesPowerOfTwo(value, -exponent) - scaledMean);
  const drift = compensatedSum(deviations);
  return Math.max(0, compensatedSum(deviations.map((deviation) => deviation ** 2)) - (drift * drift) / values.length);
}

/** A group of one value repeated is that value with no error, which a rounded mean would not give back. */
function groupStatistics(values: readonly number[]): GroupStatistics {
  const first = values[0] ?? 0;
  if (values.every((value) => value === first)) return { count: values.length, mean: first, scaledError: 0, exponent: 0 };
  const mean = meanOf(values);
  const exponent = exponentOf(values);
  const scaledError = Math.sqrt(scaledSquares(values, mean, exponent) / (values.length - 1) / values.length);
  return { count: values.length, mean, scaledError, exponent };
}

/** A group's error × 2^−exponent: 0 for no error, whatever the exponent. */
const errorAt = (group: GroupStatistics, exponent: number): number =>
  group.scaledError === 0 ? 0 : timesPowerOfTwo(group.scaledError, group.exponent - exponent);

/** Welch's degrees of freedom from the two standard errors at one scale, each divided by the larger. */
function welchDegrees(first: GroupStatistics, second: GroupStatistics, exponent: number): number {
  const [a, b] = [errorAt(first, exponent), errorAt(second, exponent)];
  const larger = Math.max(a, b);
  const [w1, w2] = [(a / larger) ** 2, (b / larger) ** 2];
  return (w1 + w2) ** 2 / (w1 ** 2 / (first.count - 1) + w2 ** 2 / (second.count - 1));
}

/** The exponent of the larger error, which the pair is worked at; 0 when neither group has one. */
function pairExponent(first: GroupStatistics, second: GroupStatistics): number {
  const exponents = [first, second].filter((group) => group.scaledError > 0).map((group) => group.exponent);
  return exponents.length > 0 ? Math.max(...exponents) : 0;
}

/** value × 2^shift / divisor: value brought exactly to [1, 2) and divided there, the combined power applied
 *  last, so that neither a scaled value past the largest number nor one below the smallest is formed. */
function quotientAtScale(value: number, divisor: number, shift: number): number {
  if (value === 0) return 0;
  const own = Math.floor(Math.log2(Math.abs(value)));
  return timesPowerOfTwo(timesPowerOfTwo(value, -own) / divisor, own + shift);
}

/** T = difference / (scaledSe × 2^exponent); a difference past the largest number from the halves of the means. */
function statistic(first: GroupStatistics, second: GroupStatistics, scaledSe: number, exponent: number): number {
  const difference = first.mean - second.mean;
  if (Number.isFinite(difference)) return quotientAtScale(difference, scaledSe, -exponent);
  return quotientAtScale(first.mean / 2 - second.mean / 2, scaledSe, 1 - exponent);
}

/** diff, se, T, df and pval of one pair, at the scale of the larger error; a difference or error past the
 *  largest number is #NUM! in its cell, and se is rounded only where shown. No error to divide by: #DIV/0!
 *  from T on. A T past the largest number is #NUM!, and its p 0. */
function pairTest(first: GroupStatistics, second: GroupStatistics, groups: number): CellValue[] {
  const exponent = pairExponent(first, second);
  const scaledSe = Math.hypot(errorAt(first, exponent), errorAt(second, exponent));
  const cells = [finiteOrNum(first.mean - second.mean), finiteOrNum(timesPowerOfTwo(scaledSe, exponent))];
  if (!(scaledSe > 0)) return [...cells, DIV_ZERO_ERROR, DIV_ZERO_ERROR, DIV_ZERO_ERROR];
  const t = statistic(first, second, scaledSe, exponent);
  const df = welchDegrees(first, second, exponent);
  if (!Number.isFinite(t)) return [...cells, NUM_ERROR, df, 0];
  return [...cells, t, df, studentizedRangeUpperAtRootTwo(Math.abs(t), groups, df)];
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
