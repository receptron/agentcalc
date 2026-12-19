/**
 * ln(t / cap) for the t with P(|T| > t) = 1 − level at ν degrees of freedom, worked in double-double arithmetic from
 * the far-tail asymptote ln t = −ln(1 − level)/ν + (ln ν + its shape difference)/2 (see logFarQuantile), every term a
 * pair, so its sign holds where the double log's rounding hides it. The level and ν are brought to ν's binade
 * together, exactly, so the scaled quotient stays in the range where its products are exact; the level series and the
 * shape series may take operands below that range (a subnormal ν), where a lost correction is far below the
 * ambiguity band. Pure.
 */

import { BRACKET_CAP } from "./doubling-bracket-math";
import { ddAdd, ddDivideBy, ddMultiply, ddNegate, ddOf, ddValue, twoSum, type DoubleDouble } from "./double-double-math";
import { ddLog, ddTimesPowerOfTwo, LN2_PAIR } from "./double-double-log-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";
import { farShapeDifference } from "./far-shape-difference-math";

const LOG_CAP_PAIR = ddMultiply(ddOf(Math.log2(BRACKET_CAP)), LN2_PAIR);
// Below it −ln(1 − x)/x = 1 + x/2 + x²/3 + … reaches past the digits the sign needs within SERIES_TERMS terms.
const SERIES_BELOW = 2 ** -10;
const SERIES_TERMS = 12;

/** −ln(1 − x)/x for 0 ≤ x < SERIES_BELOW, its series by Horner's rule. */
const logRatioSeries = (x: number): DoubleDouble =>
  Array.from({ length: SERIES_TERMS }, (_, index) => SERIES_TERMS - index).reduce((sum, n) => ddAdd(ddDivideBy(ddOf(1), n), ddMultiply(ddOf(x), sum)), ddOf(0));

/** −ln(1 − level) × 2^shift as a pair. */
function scaledNegativeLog1p(level: number, shift: number): DoubleDouble {
  if (level < SERIES_BELOW) return ddMultiply(ddOf(timesPowerOfTwo(level, shift)), logRatioSeries(level));
  const [hi, lo] = twoSum(1, -level);
  return ddTimesPowerOfTwo(ddNegate(ddLog({ hi, lo })), shift);
}

/** ln ν as a pair, from ν = mantissa × 2^exponent. */
const binadeLog = (mantissa: number, exponent: number): DoubleDouble => ddAdd(ddMultiply(ddOf(exponent), LN2_PAIR), ddLog(ddOf(mantissa)));

/** ln(t / cap), for a level and degrees of freedom whose t is near the cap; NaN where ν/2 is past the shape series' reach. */
export function farCriticalDistance(level: number, df: number): number {
  const exponent = scaleExponent([df]);
  const mantissa = timesPowerOfTwo(df, -exponent);
  const shapeTerms = ddAdd(binadeLog(mantissa, exponent), farShapeDifference(df / 2));
  const logCritical = ddAdd(ddDivideBy(scaledNegativeLog1p(level, -exponent), mantissa), ddTimesPowerOfTwo(shapeTerms, -1));
  return ddValue(ddAdd(logCritical, ddNegate(LOG_CAP_PAIR)));
}
