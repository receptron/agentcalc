/**
 * PROPORTION.CI's rule: statsmodels' proportion_confint, the two-sided interval of a binomial
 * proportion by Wilson's score, Clopper-Pearson's beta, Agresti-Coull's, Jeffreys' or the normal
 * approximation, each split alpha / 2 to a side.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { betaQuantile, betaUpperQuantile } from "./distribution-families-math";
import { normalUpperQuantile } from "./distribution-math";

export const PROPORTION_METHODS = ["wilson", "beta", "agresti_coull", "jeffreys", "normal"] as const;
export type ProportionMethod = (typeof PROPORTION_METHODS)[number];
export type Interval = [lower: number, upper: number];

const SIDES = 2;
// Jeffreys' prior, Beta(½, ½), adds a half to both counts.
const JEFFREYS_PRIOR = 0.5;

interface Sample {
  count: number;
  trials: number;
  /** Alpha for one side. */
  tail: number;
}

const clipped = ([lower, upper]: Interval): Interval => [Math.max(0, lower), Math.min(1, upper)];
const around = (centre: number, distance: number): Interval => [centre - distance, centre + distance];

function normal({ count, trials, tail }: Sample): Interval {
  const proportion = count / trials;
  return around(proportion, normalUpperQuantile(tail) * Math.sqrt((proportion * (1 - proportion)) / trials));
}

/** Wilson's lower limit of count in trials. Its two limits are the roots of
 *  (1 + z²/n)π² − (2q + z²/n)π + q² = 0, so the lower one is q² over (1 + z²/n) times the upper one,
 *  which has no cancellation: centre minus spread, as statsmodels takes it, leaves a few ulps where it is 0. */
function wilsonLower(count: number, trials: number, crit: number): number {
  const proportion = count / trials;
  const shrink = 1 + crit ** 2 / trials;
  const centre = (proportion + crit ** 2 / (SIDES * trials)) / shrink;
  const spread = (crit * Math.sqrt((proportion * (1 - proportion)) / trials + crit ** 2 / (SIDES ** 2 * trials ** 2))) / shrink;
  return proportion ** 2 / (shrink * (centre + spread));
}

/** The upper limit is 1 less the lower limit of the failures, as the interval is symmetric in them. */
function wilson({ count, trials, tail }: Sample): Interval {
  const crit = normalUpperQuantile(tail);
  return [wilsonLower(count, trials, crit), 1 - wilsonLower(trials - count, trials, crit)];
}

function agrestiCoull({ count, trials, tail }: Sample): Interval {
  const crit = normalUpperQuantile(tail);
  const widened = trials + crit ** 2;
  const centre = (count + crit ** 2 / SIDES) / widened;
  return around(centre, crit * Math.sqrt((centre * (1 - centre)) / widened));
}

/** Clopper-Pearson: the beta quantiles, 0 below no successes and 1 above all of them, as statsmodels. */
const clopperPearson = ({ count, trials, tail }: Sample): Interval => [
  count === 0 ? 0 : betaQuantile(tail, count, trials - count + 1),
  count === trials ? 1 : betaUpperQuantile(tail, count + 1, trials - count),
];

function jeffreys({ count, trials, tail }: Sample): Interval {
  const [a, b] = [count + JEFFREYS_PRIOR, trials - count + JEFFREYS_PRIOR];
  return [betaQuantile(tail, a, b), betaUpperQuantile(tail, a, b)];
}

const METHOD_RULES: Record<ProportionMethod, (sample: Sample) => Interval> = {
  wilson: (sample) => clipped(wilson(sample)),
  beta: clopperPearson,
  agresti_coull: (sample) => clipped(agrestiCoull(sample)),
  jeffreys,
  normal: (sample) => clipped(normal(sample)),
};

/** The interval of count successes in trials at 1 − alpha; a count below 0 or past its trials, alpha
 *  outside (0, 1), or a value past the largest number is #NUM!, and no trials #DIV/0! (statsmodels' NaN). */
export function proportionInterval(count: number, trials: number, alpha: number, method: ProportionMethod): Interval | SpreadsheetError {
  if (!Number.isFinite(count + trials + alpha) || count < 0 || count > trials || !(alpha > 0 && alpha < 1)) return NUM_ERROR;
  if (trials === 0) return DIV_ZERO_ERROR;
  return METHOD_RULES[method]({ count, trials, tail: alpha / SIDES });
}
