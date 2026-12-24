/**
 * Student's t critical value at a level so small that the mass P(0 < T < t) = level/2 is linear in t: the mass is
 * f(0)·t·(1 − (ν + 1)/(6ν)·t² + …), so where that cubic share is below a double's last digit, t = level / (2 f(0)).
 * This keeps a level where halving rounds, and needs no search. Pure; f(0) is passed in.
 */

import { SMALLEST_NORMAL } from "../decimalText";
import type { ScaledNumber } from "./scaledNumber";

// Below this share of the mass the cubic term is past a double's last digit.
const LINEAR_SHARE = 2 ** -60;
const CUBIC_DIVISOR = 6;

/** level / (2 f(0)) where the mass is linear in t to a double's digits; otherwise null. */
export function linearCritical(level: number, df: number, densityAtZero: number): number | null {
  const t = level / (2 * densityAtZero);
  // (1 + 1/ν)·t² as t² + (t/√ν)², so a tiny ν does not overflow 1/ν.
  const cubicShare = (t * t + (t / Math.sqrt(df)) ** 2) / CUBIC_DIVISOR;
  return cubicShare <= LINEAR_SHARE ? t : null;
}

// A level is scaled up by 2^this before it is divided, so a t below the normal doubles keeps its digits as a mantissa.
const LIFT_EXPONENT = 600;

/** level / (2 f(0)) as a normal mantissa times a power of two, where that t is below the normal doubles; otherwise null.
 *  There t²·(1 + 1/ν) is below 2^-970 at any ν, so the mass is linear in t. */
export function subnormalLinearCritical(level: number, densityAtZero: number): ScaledNumber | null {
  if (!(level / (2 * densityAtZero) < SMALLEST_NORMAL)) return null;
  return { mantissa: (level * 2 ** LIFT_EXPONENT) / (2 * densityAtZero), exponent: -LIFT_EXPONENT };
}

const HALF = 0.5;
// Below this, ν and the level are past a double's last digit in the tiny-ν mass's neglected terms.
const TINY = 2 ** -60;

/** √ν·sinh(level/ν) where ν and the level are tiny: the density is then √ν/2 · (1 + t²/ν)^(−½) and the mass
 *  (ν/2)·asinh(t/√ν) to a double's digits; inverted, t is within 1e-12 (the log of t carries about level²/(2ν) more).
 *  Where sinh overflows, though t may be finite, null, as where ν or the level is not tiny. */
export function tinyFreedomCritical(level: number, df: number): number | null {
  if (!(df <= TINY && level <= TINY)) return null;
  const t = Math.sqrt(df) * Math.sinh(level / df);
  return Number.isFinite(t) ? t : null;
}

/** ln of `tinyFreedomCritical` at a subnormal ν: ln √ν + level/ν − ln 2 + ln(1 − e^(−2·level/ν)), one formula at
 *  every level, so it never falls as the level rises; there the search's mass and target are subnormal doubles. Null
 *  at a normal ν, or where ν or the level is not tiny. */
export function subnormalFreedomLogCritical(level: number, df: number): number | null {
  if (!(df > 0 && df < SMALLEST_NORMAL && level <= TINY)) return null;
  const ratio = level / df;
  return HALF * Math.log(df) + ratio - Math.LN2 + Math.log(-Math.expm1(-2 * ratio));
}
