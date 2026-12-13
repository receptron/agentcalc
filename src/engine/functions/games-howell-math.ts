/**
 * GAMESHOWELL.TEST's rule: the Games-Howell test of every pair of groups, which drops ANOVA's equal
 * variances, laid out as pingouin's pairwise_gameshowell: each pair's means, their difference, its
 * standard error from the unpooled variances, T, Welch's degrees of freedom and the p value from the
 * studentized range distribution at √2·|T|. Pure.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { summarize, type SampleSummary } from "./distribution-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";
import { studentizedRangeUpper } from "./studentized-range-math";
import { pairsOf } from "./tukey-hsd-math";

const MIN_GROUPS = 2;
const GAMES_HOWELL_HEADER: CellValue[] = ["A", "B", "mean_A", "mean_B", "diff", "se", "T", "df", "pval"];

/** T, Welch's df and the p value of one pair, from each group's variance of its mean; none to compare: #DIV/0!. */
function pairTest(first: SampleSummary, second: SampleSummary, difference: number, groups: number): CellValue[] {
  const [v1, v2] = [first.variance / first.count, second.variance / second.count];
  const se = Math.sqrt(v1 + v2);
  if (!(se > 0)) return [se, DIV_ZERO_ERROR, DIV_ZERO_ERROR, DIV_ZERO_ERROR];
  const t = difference / se;
  const df = (v1 + v2) ** 2 / (v1 ** 2 / (first.count - 1) + v2 ** 2 / (second.count - 1));
  return [se, t, df, studentizedRangeUpper(Math.SQRT2 * Math.abs(t), groups, df)];
}

/** One row: groups i + 1 and j + 1, their means and difference, then the test. The pair's values are divided
 *  by a power of two near their largest first, as TUKEY.HSD's are, and the means, difference and error
 *  multiplied back; scaling by the pair rather than the table keeps a small pair's variances from vanishing. */
function pairRow([i, j]: [number, number], samples: readonly number[][]): CellValue[] {
  const [first, second] = [samples[i], samples[j]];
  if (first === undefined || second === undefined) return [];
  const exponent = scaleExponent([...first, ...second]);
  const [one, other] = [summarize(scaledBy(first, exponent)), summarize(scaledBy(second, exponent))];
  const difference = one.mean - other.mean;
  const [se, ...rest] = pairTest(one, other, difference, samples.length);
  const scaled = [one.mean, other.mean, difference, typeof se === "number" ? se : 0].map((value) => timesPowerOfTwo(value, exponent));
  return [i + 1, j + 1, ...scaled, ...rest];
}

/** GAMESHOWELL.TEST: a header, then one row per pair of groups. Fewer than two groups, or a group of
 *  fewer than two values: #DIV/0!. */
export function gamesHowell(samples: number[][]): CellValue[][] | SpreadsheetError {
  if (samples.length < MIN_GROUPS || samples.some((group) => group.length < 2)) return DIV_ZERO_ERROR;
  return [GAMES_HOWELL_HEADER, ...pairsOf(samples.length).map((pair) => pairRow(pair, samples))];
}
