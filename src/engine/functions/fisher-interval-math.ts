/**
 * The confidence interval of a correlation r over m pairs by Fisher's z, as scipy.stats.pearsonr's
 * confidence_interval and pingouin's compute_esci answer it: tanh(atanh(r) ± z/√(m − 3)).
 */

import { normalUpperQuantile } from "./distribution-math";
import { normalQuantileOfLog } from "./log-normal-tail-math";
import type { FisherAlternative } from "./fisher-exact-math";

export type CorrelationInterval = [lower: number, upper: number];

// atanh(r) has standard error 1/√(m − 3); with this many pairs or fewer scipy answers the whole range.
const PAIRS_WITHOUT_INTERVAL = 3;
const WHOLE_RANGE: CorrelationInterval = [-1, 1];

/** The interval at `confidence` (strictly between 0 and 1): two-sided, or one-sided with the open end ±1. The
 *  two-sided quantile is taken at (1 − confidence)/2, exact where scipy's 0.5 + confidence/2 rounds to 1; the
 *  one-sided one at confidence itself, where 1 − confidence would round to 1, through its logarithm so that a
 *  subnormal confidence keeps its digits. */
export function fisherInterval(r: number, pairs: number, confidence: number, alternative: FisherAlternative): CorrelationInterval {
  if (pairs <= PAIRS_WITHOUT_INTERVAL) return [...WHOLE_RANGE];
  const z = Math.atanh(r);
  const standardError = 1 / Math.sqrt(pairs - PAIRS_WITHOUT_INTERVAL);
  if (alternative === "two-sided") {
    const reach = normalUpperQuantile((1 - confidence) / 2) * standardError;
    return [Math.tanh(z - reach), Math.tanh(z + reach)];
  }
  const reach = normalQuantileOfLog(Math.log(confidence)) * standardError;
  return alternative === "less" ? [-1, Math.tanh(z + reach)] : [Math.tanh(z - reach), 1];
}
