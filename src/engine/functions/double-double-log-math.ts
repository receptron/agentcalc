/**
 * e^x and ln x in double-double arithmetic, for a decision a double's rounding cannot make. e^x reduces x by whole
 * ln 2s held as a pair, halves the rest a few times, sums its Taylor series and squares back; ln x takes the double's
 * log and one Newton step on that e^x. Domain: |x| below 340 for e^x, so that its answer stays inside the range
 * double-double-math.ts names (a tiny x, below 2^−495, gives a Taylor argument below that range, where its correction
 * is lost far below the answer's last digit), and for ln x a pair whose hi is between 2^−480 and 2^480. Pure.
 */

import { ddAdd, ddDivideBy, ddMultiply, ddNegate, ddOf, type DoubleDouble } from "./double-double-math";
import { timesPowerOfTwo } from "./scaledNumber";

/** ln 2 as a pair. */
export const LN2_PAIR: DoubleDouble = { hi: Math.LN2, lo: 2.3190468138462996e-17 };
// The reduced argument is halved this many times before its Taylor sum, which is then squared back as often.
const EXP_HALVINGS = 5;
// Taylor terms of e^r for |r| ≤ ln 2 / 2^(EXP_HALVINGS + 1): the first one left out is below the pair's last digit.
const EXP_TERMS = 12;

/** a × 2^k, exact while both parts stay normal. */
export const ddTimesPowerOfTwo = (a: DoubleDouble, k: number): DoubleDouble => ({ hi: timesPowerOfTwo(a.hi, k), lo: timesPowerOfTwo(a.lo, k) });

/** e^r for a small pair r, its Taylor series by Horner's rule. */
const expTaylor = (r: DoubleDouble): DoubleDouble =>
  Array.from({ length: EXP_TERMS }, (_, index) => EXP_TERMS - index).reduce((sum, n) => ddAdd(ddOf(1), ddDivideBy(ddMultiply(r, sum), n)), ddOf(1));

/** e^x as a pair. */
export function ddExp(x: number): DoubleDouble {
  const turns = Math.round(x / Math.LN2);
  const reduced = ddAdd(ddOf(x), ddNegate(ddMultiply(ddOf(turns), LN2_PAIR)));
  const small = expTaylor(ddTimesPowerOfTwo(reduced, -EXP_HALVINGS));
  const squared = Array.from({ length: EXP_HALVINGS }).reduce<DoubleDouble>((power) => ddMultiply(power, power), small);
  return ddTimesPowerOfTwo(squared, turns);
}

/** ln x as a pair: the double's log y, corrected by x·e^(−y) − 1. */
export function ddLog(x: DoubleDouble): DoubleDouble {
  const start = Math.log(x.hi);
  return ddAdd(ddOf(start), ddAdd(ddMultiply(x, ddExp(-start)), ddOf(-1)));
}
