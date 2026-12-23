/**
 * JONCKHEERE.TEST: the Jonckheere-Terpstra test for an ordered alternative across k independent groups, as
 * statsmodels' `jonckheere_terpstra`: J counts, over every pair of groups in order, the pairs where the later
 * group's value is larger (a tie a half), and is judged by the normal with Kendall's tie-corrected variance. Pure.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { normalUpperTail } from "./distribution-math";

export const JT_ALTERNATIVES = ["larger", "smaller", "two-sided"] as const;
export type JtAlternative = (typeof JT_ALTERNATIVES)[number];

export interface JtResult {
  statistic: number;
  pvalue: number;
  zstat: number;
  meanNull: number;
  varNull: number;
  tau: number;
}

const HALF = 0.5;
const TWO = 2;
const VARIANCE_DIVISOR = 18;
const TIE_TERM = 5;
const CROSS_DIVISOR = 9;
const QUARTER = 4;

/** Σ over tie groups of size t: t(t − 1)/2, t(t − 1)(t − 2) and t(t − 1)(2t + 5), Kendall's tie terms. */
function tieTerms(sizes: readonly number[]): { pairs: number; cubic: number; variance: number } {
  return sizes.reduce(
    (sum, t) => ({
      pairs: sum.pairs + (t * (t - 1)) / TWO,
      cubic: sum.cubic + t * (t - 1) * (t - TWO),
      variance: sum.variance + t * (t - 1) * (TWO * t + TIE_TERM),
    }),
    { pairs: 0, cubic: 0, variance: 0 },
  );
}

/** The pooled values' blocks of equal value, each as the count of each group within it, in ascending order. */
function tieBlocks(values: readonly number[], groups: readonly number[], groupCount: number): number[][] {
  const order = values.map((_, at) => at).sort((a, b) => (values[a] ?? 0) - (values[b] ?? 0));
  return order
    .reduce<{ value: number; counts: number[] }[]>((blocks, at) => {
      const last = blocks[blocks.length - 1];
      const block = last && last.value === values[at] ? last : { value: values[at] ?? 0, counts: Array.from({ length: groupCount }, () => 0) };
      if (block !== last) blocks.push(block);
      block.counts[groups[at] ?? 0] = (block.counts[groups[at] ?? 0] ?? 0) + 1;
      return blocks;
    }, [])
    .map((block) => block.counts);
}

/** Σ_g counts[g] · (Σ of `below` over groups before g). */
const laterOverEarlier = (counts: readonly number[], below: readonly number[]): number =>
  counts.reduce((total, count, g) => ({ sum: total.sum + count * total.before, before: total.before + (below[g] ?? 0) }), { sum: 0, before: 0 }).sum;

/** J: each block's values against every smaller value in an earlier group, and half of each tie in an earlier group. */
function statisticOf(blocks: readonly number[][], groupCount: number): number {
  const seen = Array.from({ length: groupCount }, () => 0);
  return blocks.reduce((sum, counts) => {
    const added = laterOverEarlier(counts, seen) + HALF * laterOverEarlier(counts, counts);
    counts.forEach((count, g) => (seen[g] = (seen[g] ?? 0) + count));
    return sum + added;
  }, 0);
}

function pvalueOf(z: number, alternative: JtAlternative): number {
  if (alternative === "larger") return normalUpperTail(z);
  return alternative === "smaller" ? normalUpperTail(-z) : TWO * normalUpperTail(Math.abs(z));
}

/** The test over values and their groups (0 to groupCount − 1, in the order of the alternative); every value tied
 *  (statsmodels' NaN tau, whatever rounding leaves of the variance) or a variance of 0 is #DIV/0!. */
export function jonckheereTerpstra(
  values: readonly number[],
  groups: readonly number[],
  groupCount: number,
  alternative: JtAlternative,
): JtResult | SpreadsheetError {
  const sizes = Array.from({ length: groupCount }, (_, g) => groups.filter((group) => group === g).length);
  const blocks = tieBlocks(values, groups, groupCount);
  if (blocks.length < TWO) return DIV_ZERO_ERROR;
  const statistic = statisticOf(blocks, groupCount);
  const between = laterOverEarlier(sizes, sizes);
  const n = values.length;
  const x = tieTerms(sizes);
  const y = tieTerms(blocks.map((counts) => counts.reduce((sum, count) => sum + count, 0)));
  const m = n * (n - 1);
  const crossTerm = n > TWO ? (x.cubic * y.cubic) / (CROSS_DIVISOR * m * (n - TWO)) : 0;
  const varS = (m * (TWO * n + TIE_TERM) - x.variance - y.variance) / VARIANCE_DIVISOR + (TWO * x.pairs * y.pairs) / m + crossTerm;
  if (!(varS > 0)) return DIV_ZERO_ERROR;
  const difference = TWO * statistic - between;
  const zstat = difference / Math.sqrt(varS);
  const totalPairs = m / TWO;
  const tau = difference / Math.sqrt((totalPairs - x.pairs) * (totalPairs - y.pairs));
  return { statistic, pvalue: pvalueOf(zstat, alternative), zstat, meanNull: between / TWO, varNull: varS / QUARTER, tau };
}
