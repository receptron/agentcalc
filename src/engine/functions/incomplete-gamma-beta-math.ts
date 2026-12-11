/**
 * GAMMAINC and BETAINC's rules: the regularized incomplete gamma P(a, x) or Q(a, x) and beta I_x(a, b), as
 * scipy.special.gammainc, gammaincc and betainc define them, worked by the engine's own (the ones GAMMA.DIST
 * and BETA.DIST use). NaN outside the domain scipy answers on. Pure numerics.
 */

import { regularizedBetaFromLogs, regularizedGammaLower, regularizedGammaUpper } from "./special-functions";

/** P(a, x), or Q(a, x) when `upper`: a ≥ 0 and x ≥ 0, not both 0 (at a = 0 the mass sits at 0). */
export function incompleteGamma(a: number, x: number, upper: boolean): number {
  if (!(a >= 0) || !(x >= 0) || (a === 0 && x === 0)) return Number.NaN;
  if (a === 0) return upper ? 0 : 1;
  return upper ? regularizedGammaUpper(a, x) : regularizedGammaLower(a, x);
}

/** I_x(a, b): a, b ≥ 0, not both 0, and 0 ≤ x ≤ 1; with a = 0 (or b = 0) the mass sits at 0 (or 1). */
export function incompleteBeta(a: number, b: number, x: number): number {
  if (!(a >= 0) || !(b >= 0) || (a === 0 && b === 0) || !(x >= 0 && x <= 1)) return Number.NaN;
  if (a === 0) return x > 0 ? 1 : 0;
  if (b === 0) return x < 1 ? 0 : 1;
  return regularizedBetaFromLogs(Math.log(x), Math.log1p(-x), a, b);
}
