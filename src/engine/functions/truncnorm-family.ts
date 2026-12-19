/**
 * scipy.stats' truncnorm: the standard normal cut to [a, b], worked in logs as scipy works it
 * (`_log_gauss_mass`, its CDF and survival function each from the other where it is near 1, and its
 * quantile through log Φ), so a far tail keeps its digits.
 */

import { gammaNormalCdf } from "./distribution-math";
import { logNormalCdfOn, normalQuantileOfLogOn } from "./log-normal-tail-math";
import type { StandardFamily } from "./standard-family";

const LOG_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
/** Above this log CDF (or log SF), scipy takes it from the other tail instead. */
const NEAR_ONE = -0.1;

// Main's Φ, not the series: a mass from the series' Φ differences breaks ties and order that main's kept (#336).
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

/** log CDF and log SF at y, each from the other where it is near 0 (the other near 1). */
function logTails(y: number, a: number, b: number): { logCdf: number; logSf: number } {
  const total = logMass(a, b);
  const [rawCdf, rawSf] = [logMass(a, y) - total, logMass(y, b) - total];
  return { logCdf: rawCdf > NEAR_ONE ? Math.log1p(-Math.exp(rawSf)) : rawCdf, logSf: rawSf > NEAR_ONE ? Math.log1p(-Math.exp(rawCdf)) : rawSf };
}

/** The quantile through log Φ from the lower end where it lies below 0, from the upper end where above, so the
 *  log probability inverted stays below log ½ and never cancels toward 0. scipy splits on a's sign alone and
 *  loses digits for q near 1 when a < 0 < b. */
function truncatedQuantile(q: number, a: number, b: number): number {
  const lowerHalf = b <= 0 || (a < 0 && Math.log(q) + logMass(a, b) <= logMass(a, 0));
  if (lowerHalf) return normalQuantileOfLog(logSum(logNormalCdf(a), Math.log(q) + logMass(a, b)));
  return -normalQuantileOfLog(logSum(logNormalCdf(-b), Math.log1p(-q) + logMass(a, b)));
}

export const truncnorm: StandardFamily = {
  shapes: ["a", "b"],
  fitsLoc: true,
  validShapes: ([a = Number.NaN, b = Number.NaN]) => a < b,
  support: ([a = Number.NaN, b = Number.NaN]) => [a, b],
  logDensity: (y, [a = Number.NaN, b = Number.NaN]) => -0.5 * y * y - LOG_SQRT_2PI - logMass(a, b),
  cdf: (y, [a = Number.NaN, b = Number.NaN]) => Math.exp(logTails(y, a, b).logCdf),
  sf: (y, [a = Number.NaN, b = Number.NaN]) => Math.exp(logTails(y, a, b).logSf),
  ppf: (q, [a = Number.NaN, b = Number.NaN]) => truncatedQuantile(q, a, b),
};
