/**
 * Student's t between 0 and t, P(0 < T < t) = ½ − P(T > t). Near t = 0 the tail is close to ½ and holds only
 * absolute digits, so a quantile solved on it stops short; this mass goes to 0 with t and keeps relative ones.
 */

import { erf } from "./engineering-math";
import { logsOfRatioShare } from "./ratio-share-math";
import { regularizedBetaFromLogs } from "./special-functions";

// From here up the large-ν approximation is the more accurate one (measured against the asymptotic
// expansion of the t tail); below, the incomplete beta keeps its digits.
export const LARGE_DF = 1e8;
const HALF = 0.5;

// Below this z, erf(z/√2) is z·√(2/π) to a double's digits: its next term is z²/6 of it.
const LINEAR_ERF_BELOW = 1e-8;
const INVERSE_ROOT_TWO_PI = 1 / Math.sqrt(2 * Math.PI);

/** P(0 < Z < z) times `scale`, ½·erf(z/√2): erf of z itself, as z² would underflow for a tiny z. Where erf is linear
 *  the scale is applied before the one rounding, so a subnormal mass keeps its digits. */
const normalCentralMass = (z: number, scale: number): number =>
  Math.abs(z) < LINEAR_ERF_BELOW ? z * scale * INVERSE_ROOT_TWO_PI : HALF * erf(z * Math.SQRT1_2) * scale;

/** P(0 < T < t) for a large ν by Abramowitz & Stegun 26.7.8, the transform the t tail uses there. */
function largeDfCentralMass(t: number, df: number, scale: number): number {
  const quarterInverse = 1 / (4 * df);
  return normalCentralMass((t * (1 - quarterInverse)) / Math.hypot(1, t * Math.sqrt(2 * quarterInverse)), scale);
}

/** P(0 < T < t) for t ≥ 0, times `scale` (a power of 2) where an inverse asks for it: ½ · I_x(½, ν/2) with
 *  x = t² / (ν + t²), taken through ln(t²/ν). */
export function studentCentralMass(t: number, df: number, scale = 1): number {
  if (t === 0) return 0;
  if (t === Number.POSITIVE_INFINITY) return HALF * scale;
  if (df >= LARGE_DF) return largeDfCentralMass(t, df, scale);
  const { logX, logComplement } = logsOfRatioShare(2 * Math.log(t) - Math.log(df));
  return HALF * regularizedBetaFromLogs(logX, logComplement, HALF, df / 2, scale);
}
