/**
 * Student's t between 0 and t, P(0 < T < t) = ½ − P(T > t). Near t = 0 the tail is close to ½ and holds only
 * absolute digits, so a quantile solved on it stops short; this mass goes to 0 with t and keeps relative ones.
 */

import { scaledOnce } from "./scaled-once-math";
import { ddAdd, ddOf, ddValue, type DoubleDouble } from "./double-double-math";
import { ddTimesPowerOfTwo } from "./double-double-log-math";
import { erf } from "./engineering-math";
import { logsOfRatioShare, logsOfRatioSharePair } from "./ratio-share-math";
import { farHalfShapePair } from "./small-shape-past-turn-math";
import { regularizedBetaFromLogs } from "./special-functions";
import { logSquareRatio, preciseLogSquareRatio } from "./square-ratio-log-math";
import { isCentralMassRoute } from "./student-lower-tail-route-math";

// From here up the large-ν approximation is the more accurate one (measured against the asymptotic
// expansion of the t tail); below, the incomplete beta keeps its digits.
export const LARGE_DF = 1e8;
const HALF = 0.5;

/** P(0 < Z < z) for the standard normal, ½·erf(z/√2): erf of z itself, as z² would underflow for a tiny z. */
const normalCentralMass = (z: number): number => HALF * erf(z * Math.SQRT1_2);

/** P(0 < T < t) for a large ν by Abramowitz & Stegun 26.7.8, the transform the t tail uses there. */
function largeDfCentralMass(t: number, df: number): number {
  const quarterInverse = 1 / (4 * df);
  return normalCentralMass((t * (1 - quarterInverse)) / Math.hypot(1, t * Math.sqrt(2 * quarterInverse)));
}

/** P(0 < T < t) for t ≥ 0: ½ · I_x(½, ν/2) with x = t² / (ν + t²), taken through ln(t²/ν), whose low part reaches the route past the turn below the CDF's bound. */
export function studentCentralMass(t: number, df: number): number {
  if (t === 0) return 0;
  if (t === Number.POSITIVE_INFINITY) return HALF;
  if (df >= LARGE_DF) return largeDfCentralMass(t, df);
  if (!isCentralMassRoute(df)) {
    // Above the CDF's bound b is large enough that M's own parts, not ln y, set its digits; the low part is not formed.
    const { logX, logComplement } = logsOfRatioShare(2 * Math.log(t) - Math.log(df));
    return scaledOnce(HALF, (scale) => regularizedBetaFromLogs(logX, logComplement, HALF, df / 2, scale));
  }
  const logRatio = logSquareRatio(t, df);
  const { logX, logComplement, logComplementLow } = logsOfRatioSharePair(logRatio.hi, logRatio.lo);
  return scaledOnce(HALF, (scale) => regularizedBetaFromLogs(logX, logComplement, HALF, df / 2, scale, logComplementLow));
}

/** 2·P(0 < T < t) = I_x(½, ν/2) as a pair, where its far form holds and the CDF's route keeps ln(1 − x)'s low part. */
function doubledCentralMassPair(t: number, df: number): DoubleDouble | undefined {
  if (!(isCentralMassRoute(df) && t > 0 && t < Number.POSITIVE_INFINITY)) return undefined;
  const logRatio = preciseLogSquareRatio(t, df);
  const { logComplement, logComplementLow } = logsOfRatioSharePair(logRatio.hi, logRatio.lo);
  return farHalfShapePair(Math.exp(logComplement), logComplement, logComplementLow, df / 2);
}

/** Whether P(0 < T < t) ≥ target, from the mass as a pair where there is one: a rounded mass equal to the target does
 *  not say which side of it the mass lies. Elsewhere the rounded mass is compared. */
export function studentCentralMassReaches(t: number, df: number, target: number): boolean {
  const doubled = doubledCentralMassPair(t, df);
  if (doubled === undefined) return studentCentralMass(t, df) >= target;
  return ddValue(ddAdd(ddTimesPowerOfTwo(doubled, -1), ddOf(-target))) >= 0;
}
