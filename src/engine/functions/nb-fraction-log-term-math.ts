/**
 * The negative binomial's log mass at a fractional count 0 < y < 1, in the whole counts' saddle-point form
 * (binomialTerm.ts) with its terms in y kept whole. With s = 1/α, δ the Stirling remainder of ln n! and H the half
 * deviance,
 *   ln P = (δ(s + y) − δ(s)) − H − ½ ln(1 + αy) − (ln Γ(1 + y) − y ln y + y),
 * four parts none of which is positive, so their sum cancels nothing, and each is formed over y, so a tiny y keeps
 * its digits. Pure numerics.
 */

import { negativeBinomialHalfDeviance } from "./nb-deviance-math";
import { logGammaOnePlusOverB, SMALL_SHAPE } from "./small-shape-past-turn-math";
import { logGamma, stirlingCorrectionRiseOverB } from "./special-functions";

const HALF = 0.5;
const SMALLEST_NORMAL = 2 ** -1022;
// From here Stirling's series holds δ to a double's precision (special-functions.ts).
const SERIES_FROM = 10;

/** ln Γ(1 + y) − y ln y + y for 0 < y < 1, through ln Γ(1 + y)/y's series where y is small, so ln Γ(1 + y) keeps its
 *  digits near 0. */
function fractionGammaPart(y: number): number {
  if (y <= SMALL_SHAPE) return y * (logGammaOnePlusOverB(y) - Math.log(y) + 1);
  return logGamma(1 + y) - y * Math.log(y) + y;
}

/** ln(z/(z + y)), from the logs apart where the ratio leaves the normal doubles. */
function logShareOfZ(z: number, y: number): number {
  const ratio = z / (z + y);
  return ratio >= SMALLEST_NORMAL ? Math.log(ratio) : Math.log(z) - Math.log(z + y);
}

/** ln(1 − y/((z + y)(z + 1))) = ln(z(z + y + 1)/((z + y)(z + 1))): by log1p while the share is small, from the
 *  ratios where it nears 1, as it does for z far below y. */
function logStepRatio(z: number, y: number): number {
  const share = y / ((z + y) * (z + 1));
  return share < HALF ? Math.log1p(-share) : logShareOfZ(z, y) + Math.log1p(y / (z + 1));
}

/** The rise over y of one step δ(z) − δ(z + 1) = (z + ½) ln(1 + 1/z) − 1, its logarithms' difference formed whole. */
const stepRise = (z: number, y: number): number => y * Math.log1p(1 / (z + y)) + (z + HALF) * logStepRatio(z, y);

/** δ(s + y) − δ(s): the steps' rises up to Stirling's series, then its rise over y, so neither side rounds away. */
function remainderRise(size: number, y: number): number {
  const state = { z: size, sum: 0 };
  while (state.z < SERIES_FROM) {
    state.sum += stepRise(state.z, y);
    state.z += 1;
  }
  return state.sum + y * stirlingCorrectionRiseOverB(state.z, y);
}

/** ln of the negative binomial's mass at 0 < y < 1 with mean μ > 0 and α > 0, Γ taking the place of the factorials. */
export function negativeBinomialFractionLogTerm(y: number, mean: number, alpha: number): number {
  const shared = remainderRise(1 / alpha, y) - negativeBinomialHalfDeviance(y, mean, alpha);
  return shared - HALF * Math.log1p(alpha * y) - fractionGammaPart(y);
}
