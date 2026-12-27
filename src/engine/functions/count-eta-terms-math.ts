/**
 * A Poisson log fit's per-row log-likelihood, half deviance and Pearson part, from the linear predictor η as well as
 * the mean μ = e^η. Where μ is a normal double they are the usual saddle-point forms; below the normal doubles μ has
 * lost its digits (or rounded to 0) while η has not, so a positive count's terms are formed from η: y·η − μ − ln Γ(y + 1),
 * y·(ln y − η) − y + μ and y²·e^(−η) − 2y + μ. Pure numerics.
 */

import { deviance, poissonLogTerm } from "./binomialTerm";
import { logGammaOnePlusOverB, SMALL_SHAPE } from "./small-shape-past-turn-math";
import { logGamma } from "./special-functions";

const SMALLEST_NORMAL = 2 ** -1022;

/** (y − μ)² / μ, divided before it is squared so counts near the largest number do not overflow, or over √μ where a
 *  mean near the smallest double makes that ratio pass the doubles; μ at y = 0, where a mean rounded to 0 leaves 0/0. */
function pearsonPart(y: number, mean: number): number {
  if (y === 0) return mean;
  const residual = y - mean;
  const ratio = residual / mean;
  return Number.isFinite(ratio) ? residual * ratio : (residual / Math.sqrt(mean)) ** 2;
}

/** True where μ keeps a double's digits and the mean's own forms apply. */
const meanHolds = (y: number, mean: number): boolean => y === 0 || mean >= SMALLEST_NORMAL;

/** ln Γ(1 + y) for y ≥ 0, through its series over y where y is small, so a tiny count keeps its digits. */
const logGammaOnePlus = (y: number): number => (y <= SMALL_SHAPE ? y * logGammaOnePlusOverB(y) : logGamma(1 + y));

/** ln(e^(−μ)·μʸ / Γ(y + 1)), from η where μ is below the normal doubles. */
export function countLogTerm(y: number, mean: number, eta: number): number {
  if (meanHolds(y, mean)) return poissonLogTerm(y, mean);
  return y * eta - mean - logGammaOnePlus(y);
}

/** y·ln(y/μ) − (y − μ), half the unit deviance (μ at y = 0), from η where μ is below the normal doubles. */
export function countHalfDeviance(y: number, mean: number, eta: number): number {
  if (y === 0) return mean;
  if (mean >= SMALLEST_NORMAL) return deviance(y, mean);
  return y * (Math.log(y) - eta) - y + mean;
}

/** (y − μ)²/μ, from η where μ is below the normal doubles: y²·e^(−η) as one exponential, since y² can underflow and
 *  e^(−η) overflow apart. */
export function countPearsonPart(y: number, mean: number, eta: number): number {
  if (meanHolds(y, mean)) return pearsonPart(y, mean);
  return Math.exp(2 * Math.log(y) - eta) - 2 * y + mean;
}
