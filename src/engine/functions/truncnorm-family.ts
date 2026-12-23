/**
 * scipy.stats' truncnorm: the standard normal cut to [a, b]. Its CDF, SF and density are truncnorm-mass-math's
 * ratios of hazard integrals, so neither a narrow interval nor a far one loses digits to a difference of Φs or of
 * large logs, as scipy's `_log_gauss_mass` does. Its quantile is started through log Φ as scipy works it, then
 * polished on that CDF (truncnorm-quantile-math).
 */

import { gammaNormalCdf } from "./distribution-math";
import { logNormalCdfOn, normalQuantileOfLogOn } from "./log-normal-tail-math";
import type { StandardFamily } from "./standard-family";
import { truncatedNormalLogDensity, truncatedNormalTails } from "./truncnorm-mass-math";
import { polishedTruncnormQuantile } from "./truncnorm-quantile-math";

// The quantile's start inverts main's Φ; the polish then answers from the CDF.
const normalCdf = gammaNormalCdf;
const logNormalCdf = (x: number): number => logNormalCdfOn(x, gammaNormalCdf);
const normalQuantileOfLog = (y: number): number => normalQuantileOfLogOn(y, gammaNormalCdf);

/** log(e^p − e^q) for p ≥ q. */
const logDifference = (p: number, q: number): number => p + Math.log1p(-Math.exp(q - p));
/** log(e^p + e^q). */
const logSum = (p: number, q: number): number => Math.max(p, q) + Math.log1p(Math.exp(-Math.abs(p - q)));

/** log(Φ(b) − Φ(a)), scipy's _log_gauss_mass: from whichever tail holds the interval. */
function logMass(a: number, b: number): number {
  if (b <= 0) return logDifference(logNormalCdf(b), logNormalCdf(a));
  if (a > 0) return logDifference(logNormalCdf(-a), logNormalCdf(-b));
  return Math.log1p(-normalCdf(a) - normalCdf(-b));
}

/** The quantile's start: through log Φ from the lower end where it lies below 0, from the upper end where above, so the
 *  log probability inverted stays below log ½ and never cancels toward 0. scipy splits on a's sign alone and
 *  loses digits for q near 1 when a < 0 < b. */
function startingQuantile(q: number, a: number, b: number): number {
  const lowerHalf = b <= 0 || (a < 0 && Math.log(q) + logMass(a, b) <= logMass(a, 0));
  if (lowerHalf) return normalQuantileOfLog(logSum(logNormalCdf(a), Math.log(q) + logMass(a, b)));
  return -normalQuantileOfLog(logSum(logNormalCdf(-b), Math.log1p(-q) + logMass(a, b)));
}

export const truncnorm: StandardFamily = {
  shapes: ["a", "b"],
  fitsLoc: true,
  validShapes: ([a = Number.NaN, b = Number.NaN]) => a < b,
  support: ([a = Number.NaN, b = Number.NaN]) => [a, b],
  logDensity: (y, [a = Number.NaN, b = Number.NaN]) => truncatedNormalLogDensity(y, a, b),
  cdf: (y, [a = Number.NaN, b = Number.NaN]) => truncatedNormalTails(y, a, b).cdf,
  sf: (y, [a = Number.NaN, b = Number.NaN]) => truncatedNormalTails(y, a, b).sf,
  ppf: (q, [a = Number.NaN, b = Number.NaN]) => polishedTruncnormQuantile(startingQuantile(q, a, b), q, a, b),
};
