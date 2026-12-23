/**
 * The tails of the noncentral F and chi-square, as scipy's ncf and ncx2: the Poisson mixture, over j with
 * weight Poisson(j; λ/2), of the central tail with 2j more numerator degrees of freedom. The upper tail of
 * each component rises with j and the lower tail falls. Pure.
 */

import { poissonTerm } from "./binomialTerm";
import { fBetaLogs } from "./distribution-families-math";
import { regularizedBetaFromLogs, regularizedGammaLower, regularizedGammaUpper } from "./special-functions";

// A sum stops once what is left is below this share of it; every term is positive.
const RELATIVE_REST = Number.EPSILON / 4;
// Past this many terms the sum is refused rather than run: the count grows with the square root of the noncentrality.
export const MAX_MIXTURE_TERMS = 100_000;

/** The central tail at mixture index j, and whether it rises with j (an upper tail) or falls (a lower tail). */
export interface MixedTail {
  readonly at: (j: number) => number;
  readonly rising: boolean;
}

interface Walk {
  j: number;
  sum: number;
  // What rounding has dropped from `sum` so far (Neumaier): thousands of terms added to a sum near 1 otherwise lose its last digits.
  dropped: number;
  terms: number;
}

/** Adds a term to the walk's sum, keeping what rounding drops. */
function addTerm(walk: Walk, term: number): void {
  const total = walk.sum + term;
  walk.dropped += Math.abs(walk.sum) >= Math.abs(term) ? walk.sum - total + term : term - total + walk.sum;
  walk.sum = total;
}

/** Whether what one direction leaves, at most `restWeight` of tails no larger than `tailBound`, is negligible beside `sum`. */
const settled = (restWeight: number, tailBound: number, sum: number): boolean => restWeight * tailBound <= RELATIVE_REST * sum;

/** The Poisson weight left past j going up: the next is w·mean/(j + 1), and each after falls by mean/(j + 2) at most; infinite while they may not fall. */
function weightAbove(weight: number, j: number, mean: number): number {
  const later = mean / (j + 2);
  return later < 1 ? (weight * (mean / (j + 1))) / (1 - later) : Number.POSITIVE_INFINITY;
}

/** The Poisson weight left below j going down: the next is w·j/mean, and each before falls by j/mean at most (j is below the mean). */
const weightBelow = (weight: number, j: number, mean: number): number => (weight * (j / mean)) / (1 - j / mean);

/** Adds terms from `walk.j` stepping by `step` until the rest is negligible (true), j passes 0 (true), or a term is NaN or the budget runs out (false). */
function walkOut(tail: MixedTail, mean: number, walk: Walk, step: 1 | -1, budget: number): boolean {
  const upward = step === 1;
  while (walk.j >= 0 && walk.terms < budget) {
    const [weight, value] = [poissonTerm(walk.j, mean), tail.at(walk.j)];
    addTerm(walk, weight * value);
    walk.terms += 1;
    if (Number.isNaN(walk.sum)) return false;
    const rest = upward ? weightAbove(weight, walk.j, mean) : weightBelow(weight, walk.j, mean);
    if (settled(rest, upward === tail.rising ? 1 : value, walk.sum)) return true;
    walk.j += step;
  }
  return walk.j < 0;
}

/** Σ_j Poisson(j; mean) · tail(j), summed out from the mode and capped at 1, which rounding can pass; NaN when `budget` terms do not settle it. */
export function poissonMixture(tail: MixedTail, mean: number, budget = MAX_MIXTURE_TERMS): number {
  const mode = Math.floor(mean);
  const walk: Walk = { j: mode, sum: 0, dropped: 0, terms: 0 };
  if (!walkOut(tail, mean, walk, 1, budget)) return Number.NaN;
  walk.j = mode - 1;
  return walkOut(tail, mean, walk, -1, budget) ? Math.min(1, walk.sum + walk.dropped) : Number.NaN;
}

/** P(F > x), or P(F ≤ x) when `lower`, for the noncentral F with d1 and d2 degrees of freedom and noncentrality λ (scipy's ncf). */
export function noncentralFTail(x: number, d1: number, d2: number, noncentrality: number, lower = false): number {
  if (x <= 0) return lower ? 0 : 1;
  const { logX, logComplement } = fBetaLogs(x, d1, d2);
  const at = lower
    ? (j: number): number => regularizedBetaFromLogs(logX, logComplement, d1 / 2 + j, d2 / 2)
    : (j: number): number => regularizedBetaFromLogs(logComplement, logX, d2 / 2, d1 / 2 + j);
  return poissonMixture({ at, rising: !lower }, noncentrality / 2);
}

/** P(X > x), or P(X ≤ x) when `lower`, for the noncentral chi-square with k degrees of freedom and noncentrality λ (scipy's ncx2). */
export function noncentralChiSquareTail(x: number, df: number, noncentrality: number, lower = false): number {
  if (x <= 0) return lower ? 0 : 1;
  const at = lower ? (j: number): number => regularizedGammaLower(df / 2 + j, x / 2) : (j: number): number => regularizedGammaUpper(df / 2 + j, x / 2);
  return poissonMixture({ at, rising: !lower }, noncentrality / 2);
}
