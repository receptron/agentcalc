/**
 * The confidence interval of a correlation r over m pairs by Fisher's z, as scipy.stats.pearsonr's
 * confidence_interval and pingouin's compute_esci answer it: tanh(atanh(r) ± z/√(m − 3)).
 */

import { normalUpperQuantile } from "./distribution-math";
import type { FisherAlternative } from "./fisher-exact-math";

export type CorrelationInterval = [lower: number, upper: number];

// atanh(r) has standard error 1/√(m − 3); with this many pairs or fewer scipy answers the whole range.
const PAIRS_WITHOUT_INTERVAL = 3;
const WHOLE_RANGE: CorrelationInterval = [-1, 1];

/** The interval at `confidence` (strictly between 0 and 1): two-sided, or one-sided with the open end ±1. The
 *  quantile is taken from its upper tail, 1 − confidence being exact where 0.5 + confidence/2 (scipy's) rounds. */
export function fisherInterval(r: number, pairs: number, confidence: number, alternative: FisherAlternative): CorrelationInterval {
  if (pairs <= PAIRS_WITHOUT_INTERVAL) return [...WHOLE_RANGE];
  const z = Math.atanh(r);
  const standardError = 1 / Math.sqrt(pairs - PAIRS_WITHOUT_INTERVAL);
  if (alternative === "two-sided") {
    const reach = normalUpperQuantile((1 - confidence) / 2) * standardError;
    return [Math.tanh(z - reach), Math.tanh(z + reach)];
  }
  const reach = normalUpperQuantile(1 - confidence) * standardError;
  return alternative === "less" ? [-1, Math.tanh(z + reach)] : [Math.tanh(z - reach), 1];
}
