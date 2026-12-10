/**
 * The tail of a t statistic a t-test answers: Excel's 1 (the tail beyond |t|) or 2 (both tails), or
 * scipy's directional alternatives, "less" (P(T ≤ t)) and "greater" (P(T ≥ t)).
 */

import { studentUpperTail, tTestProbability, type TStatistic } from "./distribution-math";
import type { FisherAlternative } from "./fisher-exact-math";

export type TTail = 1 | 2 | "less" | "greater";

const TWO_TAILS = 2;

/** A tails number, truncated, or one of scipy's words ("two-sided" being both tails); null when it is
 *  neither 1 nor 2. */
export function tailOf(tails: number | FisherAlternative): TTail | null {
  if (tails === "two-sided") return TWO_TAILS;
  if (tails === "less" || tails === "greater") return tails;
  const whole = Math.trunc(tails);
  return whole === 1 || whole === TWO_TAILS ? whole : null;
}

/** The p value of a t statistic in the tail `tail` names. */
export function tTailProbability(statistic: TStatistic, tail: TTail): number {
  if (tail === "greater") return studentUpperTail(statistic.t, statistic.df);
  if (tail === "less") return studentUpperTail(-statistic.t, statistic.df);
  return tTestProbability(statistic, tail);
}
