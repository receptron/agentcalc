/**
 * A last Newton step for Student's t quantile at a fractional ν. There the search reads a rounded tail or mass, whose
 * relative error, magnified by measure/(t·density) as ν shrinks, leaves the root many units off. The residual taken
 * from P(T ≤ t) as a pair (student-cdf-pair-math) has digits to spare, so one step from the search's root lands on it
 * within the step's own rounding. Pure.
 */

import { ddAdd, ddNegate, ddOf, ddValue, type DoubleDouble } from "./double-double-math";
import { logBeta } from "./special-functions";
import { studentCdfAboveMedianPair } from "./student-cdf-pair-math";

const HALF = 0.5;
// From here up the search's root is within a few units already, and is kept as it is.
export const POLISH_BELOW_DF = 1;
// A step corrects the search's last digits; a longer one means the search stopped short of the root on purpose (a cap).
const POLISH_REACH = 2 ** -30;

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

/** The search's root t > 0 moved by one Newton step on measure(t) = target, at a fractional ν; otherwise t. */
export function polishedStudentRoot(t: number, df: number, target: number, falling: boolean): number {
  if (!(df < POLISH_BELOW_DF) || !(t > 0) || !Number.isFinite(t)) return t;
  const excess = measureExcess(studentCdfAboveMedianPair(t, df), target, falling);
  const share = ((falling ? 1 : -1) * excess) / Math.exp(logRateInLogT(t, df));
  return Math.abs(share) <= POLISH_REACH ? t + t * share : t;
}
