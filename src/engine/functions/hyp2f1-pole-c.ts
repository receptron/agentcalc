// ₂F₁(a, b; c; x) at a non-positive integer c, where the series is 0/0 or a pole and the answer is a
// convention: scipy's (Cephes') choices, case by case, so HYP2F1 answers what scipy.special.hyp2f1 does.

import { isNonPositiveInteger } from "./gamma-real-math";

// Cephes refuses the truncated binomial series past this many terms, and where its terms cancel past this.
const MOST_BINOMIAL_TERMS = 1e5;
const LARGEST_BINOMIAL_CANCELLATION = 1e9;

/** Σ (a)ₖ xᵏ/k! for k = 0 … −b: (1 − x)^−a cut where c = b stops it, as Cephes' hyp2f1_neg_c_equal_bc;
 *  NaN past its term cap or where the terms cancel too far. */
function truncatedBinomial(a: number, b: number, x: number): number {
  if (!(Math.abs(b) < MOST_BINOMIAL_TERMS)) return Number.NaN;
  const state = { term: 1, sum: 1, largest: 1 };
  Array.from({ length: -b }, (_, index) => index + 1).forEach((k) => {
    state.term *= ((a + k - 1) * x) / k;
    state.largest = Math.max(state.largest, Math.abs(state.term));
    state.sum += state.term;
  });
  return 1 + state.largest / Math.abs(state.sum) > LARGEST_BINOMIAL_CANCELLATION ? Number.NaN : state.sum;
}

/** Whether a or b is a non-positive integer the series stops at before c's pole. */
const stopsBeforePole = (a: number, b: number, c: number): boolean => (isNonPositiveInteger(a) && a > c) || (isNonPositiveInteger(b) && b > c);

type Series = (a: number, b: number, c: number, x: number) => number;

/** ₂F₁(a, b; c; x) with c = b cancelling: the cut binomial series inside the unit disc, else the polynomial
 *  a stops before the pole, else NaN. */
function cancelledByB(a: number, b: number, x: number, insideDisc: boolean, polynomial: Series): number {
  if (insideDisc) return truncatedBinomial(a, b, x);
  return isNonPositiveInteger(a) && a > b ? polynomial(a, b, b, x) : Number.NaN;
}

/** ₂F₁(a, b; c; x) with c = a cancelling: (1 − x)^−b inside the unit disc, else the polynomial b stops before
 *  the pole (the same function), else NaN. */
function cancelledByA(a: number, b: number, x: number, insideDisc: boolean, polynomial: Series): number {
  if (insideDisc) return Math.pow(1 - x, -b);
  return isNonPositiveInteger(b) && b > a ? polynomial(a, b, a, x) : Number.NaN;
}

/** ₂F₁ at a non-positive integer c and x ≠ 0, as scipy: 1 when a or b is 0 (c not), the limit when c equals
 *  a or b, the polynomial when a or b stops the series before the pole, and NaN (scipy's inf) otherwise. */
export function atNonPositiveC(a: number, b: number, c: number, x: number, polynomial: Series): number {
  if ((a === 0 || b === 0) && c !== 0) return 1;
  const insideDisc = Math.abs(x) < 1 || x === -1;
  // scipy takes c = a = −1 as the two-term series 1 + b·x at any x, where at a lower c = a it takes the limit.
  if (a === c && c === -1) return polynomial(a, b, c, x);
  if (b === c) return cancelledByB(a, b, x, insideDisc, polynomial);
  if (a === c) return cancelledByA(a, b, x, insideDisc, polynomial);
  return stopsBeforePole(a, b, c) ? polynomial(a, b, c, x) : Number.NaN;
}
