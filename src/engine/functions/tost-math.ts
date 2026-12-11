/**
 * TOST's rule, statsmodels' ttost_ind and ttost_paired: two one-sided t-tests that the difference of
 * the means (or the mean difference) lies inside (low, upp), each with T.TEST's statistic taken against
 * a bound instead of 0. The p value is the larger of the two.
 */

import { pairedT, pooledT, summarize, welchT, type SampleSummary, type TStatistic } from "./distribution-math";
import { tTailProbability } from "./tTails";

/** The t of the data against a hypothesized difference. */
export type ShiftedT = (difference: number) => TStatistic;

export interface Bounds {
  low: number;
  upp: number;
}

export interface OneSided {
  statistic: number;
  pvalue: number;
}

export interface Tost {
  pvalue: number;
  lower: OneSided;
  upper: OneSided;
  df: number;
}

/** The paired t of the differences against each difference. */
export const pairedShift =
  (differences: readonly number[]): ShiftedT =>
  (difference) =>
    pairedT(differences.map((value) => value - difference));

/** The two-sample t, pooled or Welch, of the first sample shifted down by each difference. */
export function twoSampleShift(first: readonly number[], second: readonly number[], pooled: boolean): ShiftedT {
  const [firstSummary, secondSummary] = [summarize([...first]), summarize([...second])];
  const t = pooled ? pooledT : welchT;
  return (difference) => t(shifted(firstSummary, difference), secondSummary);
}

const shifted = (summary: SampleSummary, difference: number): SampleSummary => ({ ...summary, mean: summary.mean - difference });

/** H0 difference ≤ low against "larger", H0 difference ≥ upp against "smaller", as statsmodels. Null
 *  when a statistic is not finite (a sample that never varies, or too few values), as T.TEST's #DIV/0!. */
export function tost(tAgainst: ShiftedT, { low, upp }: Bounds): Tost | null {
  const [atLow, atUpp] = [tAgainst(low), tAgainst(upp)];
  if (![atLow.t, atUpp.t, atLow.df].every(Number.isFinite)) return null;
  const lower = { statistic: atLow.t, pvalue: tTailProbability(atLow, "greater") };
  const upper = { statistic: atUpp.t, pvalue: tTailProbability(atUpp, "less") };
  return { pvalue: Math.max(lower.pvalue, upper.pvalue), lower, upper, df: atLow.df };
}
