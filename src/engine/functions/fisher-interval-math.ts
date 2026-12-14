/**
 * The confidence interval of a correlation r over m pairs by Fisher's z, as scipy.stats.pearsonr's
 * confidence_interval and pingouin's compute_esci answer it: tanh(atanh(r) ± z/√(m − 3)).
 */

import { normalUpperQuantile } from "./distribution-math";
import { erfinv } from "./error-function-extras-math";
import { normalQuantileOfLog } from "./log-normal-tail-math";
import type { CorrelationComplement } from "./correlation-complement-math";
import type { FisherAlternative } from "./fisher-exact-math";

export type CorrelationInterval = [lower: number, upper: number];

const HALF = 0.5;

/** The z with P(|Z| ≤ z) = confidence. */
const centralQuantile = (confidence: number): number => (confidence <= HALF ? Math.SQRT2 * erfinv(confidence) : normalUpperQuantile((1 - confidence) / 2));

// Below this √2·erfinv(c) is c·√(π/2) to the last bit; one product keeps a subnormal confidence from rounding twice.
const LINEAR_QUANTILE_BELOW = 2 ** -27;

const twoSidedReach = (confidence: number, pairsBeyond: number): number =>
  confidence < LINEAR_QUANTILE_BELOW ? confidence * Math.sqrt(Math.PI / (2 * pairsBeyond)) : centralQuantile(confidence) * (1 / Math.sqrt(pairsBeyond));

// Between these 2c − 1 is exact and within erfinv's central range, where the log-Φ Newton steps cannot resolve Φ⁻¹(c).
const CENTRAL_ONE_SIDED_FROM = 0.25;
const CENTRAL_ONE_SIDED_TO = 0.75;

/** The z with P(Z ≤ z) = confidence. */
const oneSidedQuantile = (confidence: number): number =>
  confidence >= CENTRAL_ONE_SIDED_FROM && confidence <= CENTRAL_ONE_SIDED_TO
    ? Math.SQRT2 * erfinv(2 * confidence - 1)
    : normalQuantileOfLog(Math.log(confidence));

// atanh(r) has standard error 1/√(m − 3); with this many pairs or fewer scipy answers the whole range.
const PAIRS_WITHOUT_INTERVAL = 3;
const WHOLE_RANGE: CorrelationInterval = [-1, 1];

/** r and atanh(r) = sign·(ln(1 + |r|) − ½ ln(1 − r²)): from `complement`, 1 − r² itself, where it is given. */
function fisherPoint(r: number, complement: CorrelationComplement | undefined): { r: number; z: number } {
  if (complement === undefined) return { r, z: Math.atanh(r) };
  const { value, logarithm } = complement;
  // √(1 − q) as 1 − q/(1 + √(1 − q)), so that a q of an ulp or less rounds once, not twice.
  const [sign, magnitude] = [Math.sign(r), 1 - value / (1 + Math.sqrt(1 - value))];
  return { r: sign * magnitude, z: sign * (Math.log1p(magnitude) - logarithm / 2) };
}

/** tanh(atanh(r) + reach) kept on reach's side of r, which the atanh round trip can cross by an ulp. */
const movedFrom = (r: number, z: number, reach: number): number => {
  if (reach === 0) return r;
  const moved = Math.tanh(z + reach);
  return reach > 0 ? Math.max(r, moved) : Math.min(r, moved);
};

/** The interval at `confidence` (strictly between 0 and 1): two-sided, or one-sided with the open end ±1. The
 *  two-sided quantile is √2·erfinv(confidence) up to one half, where (1 − confidence)/2 would round to ½, and the
 *  upper quantile at (1 − confidence)/2 above it, exact where scipy's 0.5 + confidence/2 rounds to 1; the
 *  one-sided one at confidence itself, where 1 − confidence would round to 1: √2·erfinv(2·confidence − 1) near
 *  one half, and through its logarithm elsewhere so that a subnormal confidence keeps its digits. Given
 *  `complement`, 1 − r² known to more digits than r, the correlation is placed from that. */
export function fisherInterval(
  correlation: number,
  pairs: number,
  confidence: number,
  alternative: FisherAlternative,
  complement?: CorrelationComplement,
): CorrelationInterval {
  if (pairs <= PAIRS_WITHOUT_INTERVAL) return [...WHOLE_RANGE];
  const { r, z } = fisherPoint(correlation, complement);
  if (alternative === "two-sided") {
    const reach = twoSidedReach(confidence, pairs - PAIRS_WITHOUT_INTERVAL);
    return [movedFrom(r, z, -reach), movedFrom(r, z, reach)];
  }
  const standardError = 1 / Math.sqrt(pairs - PAIRS_WITHOUT_INTERVAL);
  const reach = oneSidedQuantile(confidence) * standardError;
  return alternative === "less" ? [-1, movedFrom(r, z, reach)] : [movedFrom(r, z, -reach), 1];
}
