/**
 * ln(t² / ν) as the double 2·ln t − ln ν and what that double left out. Past its turn the t mass reads
 * ln(1 − x) = −ln(1 + t²/ν), which runs to hundreds, and multiplies it by ν/2, so the few ulps that size of number
 * loses reach the answer. The rest comes from each number's binade: ln 2 times the whole exponent is a pair far past a
 * double's digits, and the mantissa's log, below 1, adds only an ulp of its own size. Pure.
 */

import { ddAdd, ddMultiply, ddNegate, ddOf, ddValue, type DoubleDouble } from "./double-double-math";
import { ddTimesPowerOfTwo, LN2_PAIR } from "./double-double-log-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

/** ln v for v > 0, from v = mantissa × 2^exponent with the mantissa in [1, 2). */
function binadeLog(value: number): DoubleDouble {
  const exponent = scaleExponent([value]);
  return ddAdd(ddMultiply(ddOf(exponent), LN2_PAIR), ddOf(Math.log(timesPowerOfTwo(value, -exponent))));
}

/** ln(t² / ν) for finite t > 0 and ν > 0: `hi` is 2·ln t − ln ν as doubles give it, so a caller reading only it is
 *  unchanged, and `lo` is what it left out. */
export function logSquareRatio(t: number, df: number): DoubleDouble {
  const plain = 2 * Math.log(t) - Math.log(df);
  const exact = ddAdd(ddTimesPowerOfTwo(binadeLog(t), 1), ddNegate(binadeLog(df)));
  return { hi: plain, lo: ddValue(ddAdd(exact, ddOf(-plain))) };
}
