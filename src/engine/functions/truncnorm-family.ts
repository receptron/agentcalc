/**
 * scipy.stats' truncnorm: the standard normal cut to [a, b], worked in logs as scipy works it
 * (`_log_gauss_mass`, its CDF and survival function each from the other where it is near 1, and its
 * quantile through log Φ), so a far tail keeps its digits.
 */

import { normalCdf } from "./distribution-math";
import { logNormalCdf, normalQuantileOfLog } from "./log-normal-tail-math";
import { narrowCdf, narrowLogDensity, narrowLogMass, narrowNormal, narrowQuantile, narrowSf, type NarrowNormal } from "./narrow-normal-math";
import type { StandardFamily } from "./standard-family";

const LOG_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
/** Above this log CDF (or log SF), scipy takes it from the other tail instead. */
const NEAR_ONE = -0.1;

/** log(e^p − e^q) for p ≥ q. */
const logDifference = (p: number, q: number): number => p + Math.log1p(-Math.exp(q - p));
/** log(e^p + e^q). */
const logSum = (p: number, q: number): number => Math.max(p, q) + Math.log1p(Math.exp(-Math.abs(p - q)));

/** log(Φ(b) − Φ(a)), scipy's _log_gauss_mass: from whichever tail holds the interval, or the midpoint where it is narrow. */
function logMass(a: number, b: number): number {
  const narrow = narrowLogMass(a, b);
  if (narrow !== undefined) return narrow;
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
  const narrow = narrowNormal(a, b);
  if (narrow !== undefined) return narrowQuantile(narrow, q);
  const lowerHalf = b <= 0 || (a < 0 && Math.log(q) + logMass(a, b) <= logMass(a, 0));
  if (lowerHalf) return normalQuantileOfLog(logSum(logNormalCdf(a), Math.log(q) + logMass(a, b)));
  return -normalQuantileOfLog(logSum(logNormalCdf(-b), Math.log1p(-q) + logMass(a, b)));
}

/** A tail on [a, b]: from the scaled form where [a, b] is narrow, else e^ of its log from Φ's tails. */
function tailOf(a: number, b: number, narrowTail: (narrow: NarrowNormal) => number, logTail: () => number): number {
  const narrow = narrowNormal(a, b);
  return narrow === undefined ? Math.exp(logTail()) : narrowTail(narrow);
}

/** The log-density on [a, b], its log mass (or narrow form) taken once. */
function densityFor([a = Number.NaN, b = Number.NaN]: readonly number[]): (y: number) => number {
  const narrow = narrowNormal(a, b);
  if (narrow !== undefined) return (y) => narrowLogDensity(narrow, y);
  const mass = logMass(a, b);
  return (y) => -0.5 * y * y - LOG_SQRT_2PI - mass;
}

export const truncnorm: StandardFamily = {
  shapes: ["a", "b"],
  fitsLoc: true,
  validShapes: ([a = Number.NaN, b = Number.NaN]) => a < b,
  support: ([a = Number.NaN, b = Number.NaN]) => [a, b],
  logDensity: (y, shapes) => densityFor(shapes)(y),
  logDensityFor: (shapes) => densityFor(shapes),
  cdf: (y, [a = Number.NaN, b = Number.NaN]) =>
    tailOf(
      a,
      b,
      (narrow) => narrowCdf(narrow, y),
      () => logTails(y, a, b).logCdf,
    ),
  sf: (y, [a = Number.NaN, b = Number.NaN]) =>
    tailOf(
      a,
      b,
      (narrow) => narrowSf(narrow, y),
      () => logTails(y, a, b).logSf,
    ),
  ppf: (q, [a = Number.NaN, b = Number.NaN]) => truncatedQuantile(q, a, b),
};
