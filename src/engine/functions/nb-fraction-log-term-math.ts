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

/** A part split as y·overY + plain: a share of y is kept over y and multiplied in once, so a subnormal y is not
 *  rounded to its grid part by part. */
interface Split {
  overY: number;
  plain: number;
}

/** ln(1 + t)/t, 1 at t = 0. */
const logOnePlusOver = (t: number): number => (t === 0 ? 1 : Math.log1p(t) / t);

/** ln Γ(1 + y) − y ln y + y for 0 < y < 1, through ln Γ(1 + y)/y's series where y is small, so ln Γ(1 + y) keeps its
 *  digits near 0. */
function fractionGammaPart(y: number): Split {
  if (y <= SMALL_SHAPE) return { overY: logGammaOnePlusOverB(y) - Math.log(y) + 1, plain: 0 };
  return { overY: 0, plain: logGamma(1 + y) - y * Math.log(y) + y };
}

/** ln(z/(z + y)), from the logs apart where the ratio leaves the normal doubles. */
function logShareOfZ(z: number, y: number): number {
  const ratio = z / (z + y);
  return ratio >= SMALLEST_NORMAL ? Math.log(ratio) : Math.log(z) - Math.log(z + y);
}

/** The rise over y of one step δ(z) − δ(z + 1) = (z + ½) ln(1 + 1/z) − 1, its logarithms' difference
 *  ln(1 − y/((z + y)(z + 1))) formed whole: over y by log1p while that share is small, from the ratios where it nears
 *  1, as it does for z far below y. */
function stepRise(z: number, y: number): Split {
  const sharePerY = 1 / ((z + y) * (z + 1));
  const share = y * sharePerY;
  const head = Math.log1p(1 / (z + y));
  if (share < HALF) return { overY: head - (z + HALF) * sharePerY * logOnePlusOver(-share), plain: 0 };
  return { overY: head, plain: (z + HALF) * (logShareOfZ(z, y) + Math.log1p(y / (z + 1))) };
}

/** δ(s + y) − δ(s): the steps' rises up to Stirling's series, then its rise over y, so neither side rounds away. */
function remainderRise(size: number, y: number): Split {
  const state = { z: size, overY: 0, plain: 0 };
  while (state.z < SERIES_FROM) {
    const step = stepRise(state.z, y);
    state.overY += step.overY;
    state.plain += step.plain;
    state.z += 1;
  }
  return { overY: state.overY + stirlingCorrectionRiseOverB(state.z, y), plain: state.plain };
}

/** ln of the negative binomial's mass at 0 < y < 1 with mean μ > 0 and α > 0, Γ taking the place of the factorials. */
export function negativeBinomialFractionLogTerm(y: number, mean: number, alpha: number): number {
  const rise = remainderRise(1 / alpha, y);
  const gammaPart = fractionGammaPart(y);
  const shares = y * (rise.overY - gammaPart.overY) + (rise.plain - gammaPart.plain);
  return shares - negativeBinomialHalfDeviance(y, mean, alpha) - HALF * Math.log1p(alpha * y);
}
