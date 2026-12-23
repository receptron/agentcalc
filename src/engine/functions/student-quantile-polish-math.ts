/**
 * A last Newton step for Student's t quantile at a fractional ν. There the search reads a rounded tail or mass, whose
 * relative error, magnified by measure/(t·density) as ν shrinks, leaves the root many units off. The residual taken
 * from P(T ≤ t) as a pair (student-cdf-pair-math) has digits to spare, so one step from the search's root lands on it
 * within the step's own rounding. Pure.
 */

import { ddAdd, ddNegate, ddOf, ddValue, type DoubleDouble } from "./double-double-math";
import { logBeta } from "./special-functions";
import { studentCdfAboveMedianPair, studentUpperTailPair } from "./student-cdf-pair-math";

const HALF = 0.5;
// From here up the search's root is within a few units already, and is kept as it is.
export const POLISH_BELOW_DF = 1;
// A step corrects the search's last digits; a longer one means the search stopped short of the root on purpose (a cap).
const POLISH_REACH = 2 ** -30;
// Bounds on the residual's own error, absolute from P(T ≤ t) and relative from the tail's pair; the measured ones are
// some way under them.
const PAIR_RESIDUAL_ERROR = 2 ** -96;
const TAIL_RELATIVE_ERROR = 2 ** -86;
// Half a unit of t: a step whose own error could pass this is not taken.
const HALF_UNIT = 2 ** -54;

/** measure(t) − target from P(T ≤ t) as a pair: the measure is the upper tail (falling) or the mass between 0 and t. */
export function measureExcess(cdf: DoubleDouble, target: number, falling: boolean): number {
  const measure = falling ? ddAdd(ddOf(1), ddNegate(cdf)) : ddAdd(cdf, ddOf(-HALF));
  return ddValue(ddAdd(measure, ddOf(-target)));
}

/** ln(1 + e^x) without overflow. */
const logOnePlusExp = (x: number): number => (x > 0 ? x + Math.log1p(Math.exp(-x)) : Math.log1p(Math.exp(x)));

/** ln(t·f(t)) for t > 0, the t density f taken through ln(t²/ν): t² overflows long before t·f(t) underflows. */
export function logRateInLogT(t: number, df: number): number {
  const logSquareRatio = 2 * Math.log(t) - Math.log(df);
  return -logBeta(df / 2, HALF) + HALF * logSquareRatio - ((df + 1) / 2) * logOnePlusExp(logSquareRatio);
}

/** measure(t) − target, and a bound on its own error. A tail target is read from the tail's own pair, whose error is
 *  relative to the tail; elsewhere from P(T ≤ t), whose error is relative to 1. */
function residualOf(t: number, df: number, target: number, falling: boolean): { excess: number; error: number } {
  const tail = falling ? studentUpperTailPair(t, df) : undefined;
  if (tail === undefined) return { excess: measureExcess(studentCdfAboveMedianPair(t, df), target, falling), error: PAIR_RESIDUAL_ERROR };
  return { excess: ddValue(ddAdd(tail, ddOf(-target))), error: TAIL_RELATIVE_ERROR * Math.max(tail.hi, target) };
}

/** The Newton step from t as a share of t, and whether its sign is past the residual's error. Undefined from ν = 1 up,
 *  at a t that is not positive and finite, and where the residual's error over the rate t·f(t) could pass half a unit
 *  of t: at a tiny ν the rate is about as small as ν. */
function rootStep(t: number, df: number, target: number, falling: boolean): { share: number; certain: boolean } | undefined {
  if (!(df < POLISH_BELOW_DF) || !(t > 0) || !Number.isFinite(t)) return undefined;
  const rate = Math.exp(logRateInLogT(t, df));
  const { excess, error } = residualOf(t, df, target, falling);
  if (!(error <= HALF_UNIT * rate)) return undefined;
  return { share: ((falling ? 1 : -1) * excess) / rate, certain: Math.abs(excess) > error };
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
