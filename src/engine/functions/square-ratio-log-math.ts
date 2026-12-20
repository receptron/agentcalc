/**
 * ln(t² / ν) as the double 2·ln t − ln ν and what that double left out. Past its turn the t mass reads
 * ln(1 − x) = −ln(1 + t²/ν), which runs to hundreds, and multiplies it by ν/2, so the few ulps that size of number
 * loses reach the answer. The rest comes from each number's binade: ln 2 times the whole exponent as a pair, and the
 * mantissa's log, below 1, as a double (an ulp of its own size) or, at a few times the cost, as a pair. Pure.
 */

import { ddAdd, ddMultiply, ddNegate, ddOf, ddValue, type DoubleDouble } from "./double-double-math";
import { ddLog, ddTimesPowerOfTwo, LN2_PAIR } from "./double-double-log-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

type MantissaLog = (mantissa: number) => DoubleDouble;

const plainMantissaLog: MantissaLog = (mantissa) => ddOf(Math.log(mantissa));
const pairedMantissaLog: MantissaLog = (mantissa) => ddLog(ddOf(mantissa));

/** ln v for v > 0, from v = mantissa × 2^exponent with the mantissa in [1, 2). */
function binadeLog(value: number, mantissaLog: MantissaLog): DoubleDouble {
  const exponent = scaleExponent([value]);
  return ddAdd(ddMultiply(ddOf(exponent), LN2_PAIR), mantissaLog(timesPowerOfTwo(value, -exponent)));
}

function squareRatioFromBinades(t: number, df: number, mantissaLog: MantissaLog): DoubleDouble {
  const plain = 2 * Math.log(t) - Math.log(df);
  const exact = ddAdd(ddTimesPowerOfTwo(binadeLog(t, mantissaLog), 1), ddNegate(binadeLog(df, mantissaLog)));
  return { hi: plain, lo: ddValue(ddAdd(exact, ddOf(-plain))) };
}

/** ln(t² / ν) for finite t > 0 and ν > 0: `hi` is 2·ln t − ln ν as doubles give it, so a caller reading only it is
 *  unchanged, and `lo` is what it left out, short by the mantissas' ulps. Not normalized: where hi cancels to near 0,
 *  lo can exceed half its ulp. */
export const logSquareRatio = (t: number, df: number): DoubleDouble => squareRatioFromBinades(t, df, plainMantissaLog);

/** ln(t² / ν) as `logSquareRatio` gives it, its low part to a pair's digits. */
export const preciseLogSquareRatio = (t: number, df: number): DoubleDouble => squareRatioFromBinades(t, df, pairedMantissaLog);
