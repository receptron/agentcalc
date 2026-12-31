/**
 * The part of P(pB > pA) = ∫ A's density · P(pB > x) over t = logit(x) that lies past FAR_LOGIT, in closed form.
 * There 1 − x is e^(−t) to the last bit, so A's density over t is e^(−βA·t) / B(αA, βA) and P(pB > x) is
 * e^(−βB·t) / (βB·B(βB, αB)): a shape β far below 1 puts most of A's mass out where no double holds t. Pure.
 */

import type { BetaShape } from "./beta-quadrature-math";
import { logBeta } from "./special-functions";

/** Past this logit, x^α and every term of I_{1−x}(β, α)'s series after its first, each about (α + β)·e^(−t) of 1, are
 *  below a double's spacing for any two finite shapes, whose sum is at most twice the largest double. */
export const FAR_LOGIT = Math.LN2 + Math.log(Number.MAX_VALUE) - Math.log(Number.EPSILON);

/** ∫ over t > FAR_LOGIT of A's density · P(pB > x): e^(−(βA + βB)·FAR_LOGIT) / ((βA + βB)·B(αA, βA)·βB·B(βB, αB)). */
export function upperTailPastFarLogit(a: BetaShape, b: BetaShape): number {
  const rate = a.beta + b.beta;
  // A decay past the largest double outweighs any normaliser finite shapes give: the tail is 0, not ∞ − ∞.
  if (!Number.isFinite(rate * FAR_LOGIT)) return 0;
  return Math.exp(-rate * FAR_LOGIT - Math.log(rate) - logBeta(a.alpha, a.beta) - Math.log(b.beta) - logBeta(b.beta, b.alpha));
}
