/**
 * Student's t critical value at a level so small that the mass P(0 < T < t) = level/2 is linear in t: the mass is
 * f(0)·t·(1 − (ν + 1)/(6ν)·t² + …), so where that cubic share is below a double's last digit, t = level / (2 f(0)).
 * This keeps a level whose half rounds (a subnormal one), and needs no search from a seed of 0. Pure; f(0) is passed in.
 */

// Below this share of the mass the cubic term is past a double's last digit.
const LINEAR_SHARE = 2 ** -60;
const CUBIC_DIVISOR = 6;

/** level / (2 f(0)) where the mass is linear in t to a double's digits; otherwise null. */
export function linearCritical(level: number, df: number, densityAtZero: number): number | null {
  const t = level / (2 * densityAtZero);
  const cubicShare = ((1 + 1 / df) / CUBIC_DIVISOR) * t * t;
  return cubicShare <= LINEAR_SHARE ? t : null;
}
