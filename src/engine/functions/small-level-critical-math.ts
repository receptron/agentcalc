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
