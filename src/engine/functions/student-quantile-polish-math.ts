/**
 * A last Newton step for Student's t quantile at a fractional ν. There the search reads a rounded tail or mass, whose
 * relative error, magnified by measure/(t·density) as ν shrinks, leaves the root many units off. The residual taken
 * from P(T ≤ t) as a pair (student-cdf-pair-math) has digits to spare, so one step from the search's root lands on it
 * within the step's own rounding. Pure.
 */

import { logBeta } from "./special-functions";
import { measureRatioExcess } from "./student-cdf-pair-math";

const HALF = 0.5;
// From here up the search's root is within a few units already, and is kept as it is.
export const POLISH_BELOW_DF = 1;
// A step corrects the search's last digits; a longer one means the search stopped short of the root on purpose (a cap).
const POLISH_REACH = 2 ** -30;
// A bound on the summed series' own relative error; the residual's is this times its errorScale.
export const RELATIVE_RESIDUAL_ERROR = 2 ** -86;
// From here up to ν = 1 the residual's error over the rate, RELATIVE_RESIDUAL_ERROR · errorScale · target / (t·f(t)),
// is under half a unit of t at every root, where the measure is its own series and where it is ½ less the other one
// (the plan says how each was measured); so whether a root is polished turns on
// ν alone, never on q, and adjacent q are polished alike. Below it the rate is so small against the measure that a
// step would move the search's answer off the root.
export const POLISH_FROM_DF = 2 ** -26;

/** ln(1 + e^x) without overflow. */
const logOnePlusExp = (x: number): number => (x > 0 ? x + Math.log1p(Math.exp(-x)) : Math.log1p(Math.exp(x)));

/** ln(t·f(t)) for t > 0, the t density f taken through ln(t²/ν): t² overflows long before t·f(t) underflows. */
export function logRateInLogT(t: number, df: number): number {
  const logSquareRatio = 2 * Math.log(t) - Math.log(df);
  return -logBeta(df / 2, HALF) + HALF * logSquareRatio - ((df + 1) / 2) * logOnePlusExp(logSquareRatio);
}

/** The Newton step from t as a share of t, and whether its sign is past the residual's error. Undefined outside
 *  POLISH_FROM_DF ≤ ν < 1 and at a t that is not positive and finite. */
function rootStep(t: number, df: number, target: number, falling: boolean): { share: number; certain: boolean } | undefined {
  if (!(df >= POLISH_FROM_DF && df < POLISH_BELOW_DF) || !(t > 0) || !Number.isFinite(t)) return undefined;
  const { excess, errorScale } = measureRatioExcess(t, df, target, falling);
  const targetOverRate = Math.exp(Math.log(target) - logRateInLogT(t, df));
  return { share: (falling ? 1 : -1) * excess * targetOverRate, certain: Math.abs(excess) > RELATIVE_RESIDUAL_ERROR * errorScale };
}

/** The Newton step from t toward the root of measure(t) = target, as a share of t: positive where t is below the root.
 *  Undefined where the residual cannot place the root to within half a unit. */
export const pairRootShare = (t: number, df: number, target: number, falling: boolean): number | undefined => rootStep(t, df, target, falling)?.share;

/** pairRootShare where its sign is certain: the excess is past the residual's own error bound. Undefined elsewhere,
 *  so a side decided at a cap falls back to a test that can resolve a root that close. */
export function certainPairRootShare(t: number, df: number, target: number, falling: boolean): number | undefined {
  const step = rootStep(t, df, target, falling);
  return step?.certain === true ? step.share : undefined;
}

/** The search's root t > 0 moved by one Newton step on measure(t) = target, at a fractional ν; otherwise t. */
export function polishedStudentRoot(t: number, df: number, target: number, falling: boolean): number {
  const share = pairRootShare(t, df, target, falling);
  return share !== undefined && Math.abs(share) <= POLISH_REACH ? t + t * share : t;
}
