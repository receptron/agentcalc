/**
 * TUKEY.HSD's rule: Tukey's honestly significant difference test of every pair of groups after a
 * one-way analysis of variance, laid out as statsmodels' pairwise_tukeyhsd summary, with the p
 * values and intervals scipy.stats.tukey_hsd computes from the studentized range distribution.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { summarize } from "./distribution-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";
import { studentizedRangeUpper, studentizedRangeUpperQuantile } from "./studentized-range-math";

// The family-wise error rate of the intervals and of "reject", statsmodels' and scipy's default.
const FAMILY_ALPHA = 0.05;
const MIN_GROUPS = 2;
const TUKEY_HEADER: CellValue[] = ["group1", "group2", "meandiff", "p-adj", "lower", "upper", "reject"];

interface GroupSummary {
  count: number;
  mean: number;
}

/** Every pair of group indexes i < j, in the order statsmodels lists them. */
export const pairsOf = (count: number): [number, number][] =>
  Array.from({ length: count }, (_row, i) => Array.from({ length: count - i - 1 }, (_column, offset): [number, number] => [i, i + offset + 1])).flat();

/** One row: groups i + 1 and j + 1, the mean of j less that of i, its p value and interval. */
function pairRow([i, j]: [number, number], groups: GroupSummary[], meanSquare: number, critical: number, exponent: number): CellValue[] {
  const [first, second] = [groups[i] ?? { count: 1, mean: 0 }, groups[j] ?? { count: 1, mean: 0 }];
  const difference = second.mean - first.mean;
  const error = Math.sqrt((meanSquare / 2) * (1 / first.count + 1 / second.count));
  const p = studentizedRangeUpper(Math.abs(difference) / error, groups.length, groupsDegrees(groups));
  const [lower, upper] = [difference - critical * error, difference + critical * error].map((bound) => timesPowerOfTwo(bound, exponent));
  return [i + 1, j + 1, timesPowerOfTwo(difference, exponent), p, lower ?? 0, upper ?? 0, p < FAMILY_ALPHA];
}

const groupsDegrees = (groups: readonly GroupSummary[]): number => groups.reduce((sum, { count }) => sum + count, 0) - groups.length;

/** TUKEY.HSD: a header, then one row per pair of groups. Fewer than two groups, a group of fewer
 *  than two values (scipy's rule), or no spread within the groups: #DIV/0!. The values are divided
 *  by a power of two near their largest first, and each difference multiplied back. */
export function tukeyHsd(samples: number[][]): CellValue[][] | SpreadsheetError {
  if (samples.length < MIN_GROUPS || samples.some((group) => group.length < 2)) return DIV_ZERO_ERROR;
  const exponent = scaleExponent(samples.flat());
  const summaries = samples.map((group) => summarize(scaledBy(group, exponent)));
  const degrees = groupsDegrees(summaries);
  const meanSquare = summaries.reduce((sum, { count, variance }) => sum + (count - 1) * variance, 0) / degrees;
  if (!(meanSquare > 0) || !Number.isFinite(meanSquare)) return DIV_ZERO_ERROR;
  const critical = studentizedRangeUpperQuantile(FAMILY_ALPHA, summaries.length, degrees);
  return [TUKEY_HEADER, ...pairsOf(summaries.length).map((pair) => pairRow(pair, summaries, meanSquare, critical, exponent))];
}
