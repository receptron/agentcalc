/**
 * Student's t critical value at a level so small that the mass P(0 < T < t) = level/2 is linear in t: the mass is
 * f(0)·t·(1 − (ν + 1)/(6ν)·t² + …), so where that cubic share is below a double's last digit, t = level / (2 f(0)).
 * This keeps a level where halving rounds, and needs no search. Pure; f(0) is passed in.
 */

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
