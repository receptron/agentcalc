/**
 * GAMESHOWELL.TEST's rule: the Games-Howell test of every pair of groups, which drops ANOVA's equal
 * variances, laid out as pingouin's pairwise_gameshowell: each pair's means, their difference, its
 * standard error from the unpooled variances, T, Welch's degrees of freedom and the p value from the
 * studentized range distribution at √2·|T|. Pure.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";
import { studentizedRangeUpper } from "./studentized-range-math";
import { pairsOf } from "./tukey-hsd-math";

const MIN_GROUPS = 2;
const GAMES_HOWELL_HEADER: CellValue[] = ["A", "B", "mean_A", "mean_B", "diff", "se", "T", "df", "pval"];

/** One group at its own scale 2^exponent: its count, its mean (corrected once by the mean of the deviations
 *  from a first estimate, as a plain sum loses it) and the standard error of that mean. */
interface ScaledGroup {
  count: number;
  mean: number;
  error: number;
  exponent: number;
}

const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
const meanOf = (values: readonly number[]): number => total(values) / values.length;

function scaledGroup(values: readonly number[]): ScaledGroup {
  const exponent = scaleExponent(values);
  const scaled = scaledBy(values, exponent);
  const rough = meanOf(scaled);
  const mean = rough + meanOf(scaled.map((value) => value - rough));
  const squares = total(scaled.map((value) => (value - mean) ** 2));
  return { count: values.length, mean, error: Math.sqrt(squares / (values.length - 1) / values.length), exponent };
}

/** Welch's degrees of freedom from the two standard errors, each divided by the larger before squaring. */
function welchDegrees(first: ScaledGroup, second: ScaledGroup, firstError: number, secondError: number): number {
  const larger = Math.max(firstError, secondError);
  const [w1, w2] = [(firstError / larger) ** 2, (secondError / larger) ** 2];
  return (w1 + w2) ** 2 / (w1 ** 2 / (first.count - 1) + w2 ** 2 / (second.count - 1));
}

/** The pair at the larger of its two scales: the difference, its standard error, T, df and the p value;
 *  no error to divide by: #DIV/0! from T on. */
function pairTest(first: ScaledGroup, second: ScaledGroup, groups: number): { exponent: number; cells: CellValue[] } {
  const exponent = Math.max(first.exponent, second.exponent);
  const at = (value: number, group: ScaledGroup): number => timesPowerOfTwo(value, group.exponent - exponent);
  const difference = at(first.mean, first) - at(second.mean, second);
  const [firstError, secondError] = [at(first.error, first), at(second.error, second)];
  const se = Math.hypot(firstError, secondError);
  if (!(se > 0)) return { exponent, cells: [difference, se, DIV_ZERO_ERROR, DIV_ZERO_ERROR, DIV_ZERO_ERROR] };
  const t = difference / se;
  const df = welchDegrees(first, second, firstError, secondError);
  return { exponent, cells: [difference, se, t, df, studentizedRangeUpper(Math.SQRT2 * Math.abs(t), groups, df)] };
}

/** One row: groups i + 1 and j + 1, their means, then the pair's test, the difference and its error multiplied
 *  back from the pair's scale. Each group is summarised at its own scale, so a group far larger than another
 *  leaves the smaller one's spread whole. */
function pairRow([i, j]: [number, number], groups: readonly ScaledGroup[]): CellValue[] {
  const [first, second] = [groups[i], groups[j]];
  if (first === undefined || second === undefined) return [];
  const { exponent, cells } = pairTest(first, second, groups.length);
  const [difference, se, ...rest] = cells;
  const back = (value: CellValue | undefined): number => timesPowerOfTwo(typeof value === "number" ? value : 0, exponent);
  return [i + 1, j + 1, timesPowerOfTwo(first.mean, first.exponent), timesPowerOfTwo(second.mean, second.exponent), back(difference), back(se), ...rest];
}

/** GAMESHOWELL.TEST: a header, then one row per pair of groups. Fewer than two groups, or a group of
 *  fewer than two values: #DIV/0!. */
export function gamesHowell(samples: number[][]): CellValue[][] | SpreadsheetError {
  if (samples.length < MIN_GROUPS || samples.some((group) => group.length < 2)) return DIV_ZERO_ERROR;
  const groups = samples.map(scaledGroup);
  return [GAMES_HOWELL_HEADER, ...pairsOf(groups.length).map((pair) => pairRow(pair, groups))];
}
