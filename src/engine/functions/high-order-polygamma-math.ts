/**
 * ψ⁽ⁿ⁾(x) = (−1)ⁿ⁺¹·F·S for x > 0 at orders whose n! is past the doubles: F = n!/xⁿ⁺¹ by Stirling's series in
 * double-double logs, S = ζ(n + 1, x)·xⁿ⁺¹ = Σₖ (1 + k/x)^−(n+1) summed term by term, so the answer is found wherever it
 * is a double though n! and ζ(n + 1, x) are not. Pure.
 */

import { ddAdd, ddDivideBy, ddMultiply, ddNegate, ddOf, type DoubleDouble } from "./double-double-math";
import { LN2_PAIR, ddLog } from "./double-double-log-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { stirlingCorrection } from "./special-functions";

const HALF_LOG_TWO_PI = 0.5 * Math.log(2 * Math.PI);
const LOG_LARGEST = Math.log(Number.MAX_VALUE);
const LOG_SMALLEST = Math.log(Number.MIN_VALUE);
// Room for the plain-double estimate of ln F, its left-out ½ln(2πn) and its rounding at the largest orders.
const SCREEN_MARGIN = 50;

/** 0 or +∞ where F·S is surely past the doubles (S lies between 1 and 1 + x/n), so neither pairs nor the sum are formed. */
function outrightSize(n: number, x: number): number | undefined {
  const estimate = n * (Math.log(n / x) - 1) - Math.log(x);
  if (estimate - SCREEN_MARGIN > LOG_LARGEST) return Number.POSITIVE_INFINITY;
  if (estimate + Math.log1p(x / n) + SCREEN_MARGIN < LOG_SMALLEST) return 0;
  return undefined;
}

/** ln F = n·(ln(n/x) − 1) + ½ln(2πn) − ln x + Stirling's correction, its large parts in pairs. */
function logFactorialOverPower(n: number, x: number): DoubleDouble {
  const leading = ddMultiply(ddOf(n), ddAdd(ddLog(ddDivideBy(ddOf(n), x)), ddOf(-1)));
  const rest = HALF_LOG_TWO_PI + 0.5 * Math.log(n) + stirlingCorrection(n);
  return ddAdd(leading, ddAdd(ddNegate(ddLog(ddOf(x))), ddOf(rest)));
}

/** S's terms, each one exp of a log1p so its digits hold at any order; they fall, so the sum stops where they no longer count. */
function scaledSum(n: number, x: number): number {
  const state = { sum: 1, term: 1, k: 0 };
  while (state.term > Number.EPSILON * state.sum) {
    state.k += 1;
    state.term = Math.exp(-(n + 1) * Math.log1p(state.k / x));
    state.sum += state.term;
  }
  return state.sum;
}

/** ψ⁽ⁿ⁾(x) for a whole n past 170 (and safe as an integer) and a finite x > 0. */
export function highOrderPolygamma(n: number, x: number): number {
  const sign = n % 2 === 0 ? -1 : 1;
  const outright = outrightSize(n, x);
  if (outright !== undefined) return sign * outright;
  const logSize = logFactorialOverPower(n, x);
  const turns = Math.round(logSize.hi / Math.LN2);
  const reduced = ddAdd(logSize, ddNegate(ddMultiply(ddOf(turns), LN2_PAIR)));
  return sign * timesPowerOfTwo(Math.exp(reduced.hi + reduced.lo) * scaledSum(n, x), turns);
}
