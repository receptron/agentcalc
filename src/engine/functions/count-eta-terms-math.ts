/**
 * A Poisson log fit's per-row log-likelihood, half deviance and Pearson part, from the linear predictor η as well as
 * the mean μ = e^η. Where μ is a normal double they are the usual saddle-point forms; below the normal doubles μ has
 * lost its digits (or rounded to 0) while η has not, so a positive count's terms are formed from η and μ/y. Each term is
 * held to a relative 1e−13 or two steps of the subnormal grid, whichever is larger (μ/y is formed from rounded
 * exponentials before 1 is taken from it); the summaries add rows as they are rounded, so a total of a few grid steps
 * may round to 0, and a Pearson χ² within a few units of the largest double may land on either side of it. Pure
 * numerics.
 */

import { deviance, poissonLogTerm } from "./binomialTerm";
import { logGammaOnePlusOverB, SMALL_SHAPE } from "./small-shape-past-turn-math";
import { logGamma } from "./special-functions";

const SMALLEST_NORMAL = 2 ** -1022;
// Below this d = ln(μ/y), μ/y itself leaves the normal doubles and e^d is negligible beside 1 + |d|.
const FAR_SHARE_LOG = -700;
// Below this |r − 1|, r − 1 − ln r is summed from its series, as the difference would cancel.
const SERIES_BELOW = 0.5;
const SERIES_TERMS = 60;
const QUARTER = 0.25;

/** (y − μ)² / μ, divided before it is squared so counts near the largest number do not overflow, or over √μ where a
 *  mean near the smallest double makes that ratio pass the doubles; μ at y = 0, where a mean rounded to 0 leaves 0/0. */
function pearsonPart(y: number, mean: number): number {
  if (y === 0) return mean;
  const residual = y - mean;
  const ratio = residual / mean;
  return Number.isFinite(ratio) ? residual * ratio : (residual / Math.sqrt(mean)) ** 2;
}

/** True where μ keeps a double's digits and the mean's own forms apply: a normal mean or a count of 0. */
const meanHolds = (y: number, mean: number): boolean => y === 0 || mean >= SMALLEST_NORMAL;

/** ln Γ(1 + y)/y for y > 0, through its series where y is small, so a tiny count keeps its digits. */
const logGammaOnePlusOverY = (y: number): number => (y <= SMALL_SHAPE ? logGammaOnePlusOverB(y) : logGamma(1 + y) / y);

/** r − 1 − ln r, from the series in s = r − 1 near 1 (ln r taken from r itself, as s rounds to −1 where r is tiny). */
function minusLogRatio(ratio: number): number {
  const s = ratio - 1;
  if (Math.abs(s) >= SERIES_BELOW) return s - Math.log(ratio);
  const powers = Array.from({ length: SERIES_TERMS }, (_, k) => k + 2);
  return powers.reduce((state, k) => ({ power: -state.power * s, sum: state.sum + (-state.power * s) / k }), { power: -s, sum: 0 }).sum;
}

/** μ/y = e^η/y, from e^(η/4) (exact quarters of η) so a mean below the normal doubles is not rounded first. */
function meanOverCount(y: number, eta: number): number {
  const quarter = Math.exp(QUARTER * eta);
  return (quarter / y) * quarter * quarter * quarter;
}

/** ln(e^(−μ)·μʸ / Γ(y + 1)), from η where μ is below the normal doubles: y·(η − ln Γ(1 + y)/y) − μ. */
export function countLogTerm(y: number, mean: number, eta: number): number {
  if (meanHolds(y, mean)) return poissonLogTerm(y, mean);
  return y * (eta - logGammaOnePlusOverY(y)) - mean;
}

/** y·ln(y/μ) − (y − μ), half the unit deviance (μ at y = 0), from η where μ is below the normal doubles:
 *  y·(r − 1 − ln r) with r = μ/y, or y·(−1 − d) where d = η − ln y is so far below 0 that μ/y vanishes. */
export function countHalfDeviance(y: number, mean: number, eta: number): number {
  if (meanHolds(y, mean)) return y === 0 ? mean : deviance(y, mean);
  const logShare = eta - Math.log(y);
  if (logShare < FAR_SHARE_LOG) return y * (-1 - logShare);
  return y * minusLogRatio(meanOverCount(y, eta));
}

/** (y − μ)²/μ, from η where μ is below the normal doubles: y·(s²/(1 + s)) with s = μ/y − 1, or y²·e^(−η) as
 *  ((y·e^(−η/4))·e^(−η/4))² where μ/y vanishes, so a subnormal y is lifted before it rounds and only a part that passes
 *  the doubles is +∞. */
export function countPearsonPart(y: number, mean: number, eta: number): number {
  if (meanHolds(y, mean)) return pearsonPart(y, mean);
  if (eta - Math.log(y) < FAR_SHARE_LOG) {
    const quarter = Math.exp(-QUARTER * eta);
    return (y * quarter * quarter) ** 2;
  }
  const ratio = meanOverCount(y, eta);
  const share = ratio - 1;
  return y * ((share * share) / ratio);
}
