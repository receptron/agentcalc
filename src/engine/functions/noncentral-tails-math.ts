/**
 * The upper tails of the noncentral F and chi-square, as scipy's ncf.sf and ncx2.sf: the Poisson mixture,
 * over j with weight Poisson(j; λ/2), of the central upper tail with 2j more numerator degrees of freedom.
 * Pure.
 */

import { poissonTerm } from "./binomialTerm";
import { fBetaLogs } from "./distribution-families-math";
import { regularizedBetaFromLogs, regularizedGammaUpper } from "./special-functions";

// A sum stops once what is left is below this share of it; every term is positive.
const RELATIVE_REST = Number.EPSILON / 4;
// Past this many terms the sum is refused rather than run: the count grows with the square root of the noncentrality.
export const MAX_MIXTURE_TERMS = 100_000;

/** The central tail at mixture index j; it rises with j. */
type TailAt = (j: number) => number;

/** Whether the rest of one direction, at most `restWeight` of tails no larger than `tail`, is negligible beside `sum`. */
const settled = (restWeight: number, tail: number, sum: number): boolean => restWeight * tail <= RELATIVE_REST * sum;

/** Σ from the mode up: the tails are at most 1 and the Poisson weights past j fall geometrically by mean/(j + 2) at most. */
function upwardSum(tailAt: TailAt, mean: number, mode: number): { sum: number; terms: number } {
  const state = { j: mode, sum: 0, terms: 0 };
  while (state.terms <= MAX_MIXTURE_TERMS) {
    const weight = poissonTerm(state.j, mean);
    state.sum += weight * tailAt(state.j);
    state.terms += 1;
    const ratio = mean / (state.j + 2);
    if (ratio < 1 && settled((weight * ratio) / (1 - ratio), 1, state.sum)) break;
    state.j += 1;
  }
  return state;
}

/** Σ from below the mode down to 0: the tails fall as j does and the weights below j fall by (j − 1)/mean at most. */
function downwardSum(tailAt: TailAt, mean: number, mode: number, budget: number): number {
  const state = { j: mode - 1, sum: 0, terms: 0 };
  while (state.j >= 0 && state.terms <= budget) {
    const [weight, tail] = [poissonTerm(state.j, mean), tailAt(state.j)];
    state.sum += weight * tail;
    state.terms += 1;
    const ratio = state.j / mean;
    if (settled((weight * ratio) / (1 - ratio), tail, state.sum)) return state.sum;
    state.j -= 1;
  }
  return state.j < 0 ? state.sum : Number.NaN;
}

/** Σ_j Poisson(j; mean) · tailAt(j), summed out from the mode and capped at 1, which rounding can pass; NaN past MAX_MIXTURE_TERMS terms. */
function poissonMixture(tailAt: TailAt, mean: number): number {
  const mode = Math.floor(mean);
  const up = upwardSum(tailAt, mean, mode);
  if (up.terms > MAX_MIXTURE_TERMS) return Number.NaN;
  return Math.min(1, up.sum + downwardSum(tailAt, mean, mode, MAX_MIXTURE_TERMS - up.terms));
}

/** P(F > x) for the noncentral F with d1 and d2 degrees of freedom and noncentrality λ (scipy's ncf.sf). */
export function noncentralFUpper(x: number, d1: number, d2: number, noncentrality: number): number {
  if (x <= 0) return 1;
  const { logX, logComplement } = fBetaLogs(x, d1, d2);
  return poissonMixture((j) => regularizedBetaFromLogs(logComplement, logX, d2 / 2, d1 / 2 + j), noncentrality / 2);
}

/** P(X > x) for the noncentral chi-square with k degrees of freedom and noncentrality λ (scipy's ncx2.sf). */
export function noncentralChiSquareUpper(x: number, df: number, noncentrality: number): number {
  if (x <= 0) return 1;
  return poissonMixture((j) => regularizedGammaUpper(df / 2 + j, x / 2), noncentrality / 2);
}
