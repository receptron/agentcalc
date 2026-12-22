/**
 * E[max(x − pB, 0)] for pB ~ Beta(α, β) at a point x below B's mean, as a series of positive terms:
 * x^(α+1) (1 − x)^β / ((α + β) B(α + 1, β)) · Σ_{n≥1} c_n (m + (1 − m) n) / (α + n), with c_1 = 1,
 * c_{n+1} = c_n · x (α + β + n − 1) / (α + n) and m = α / (α + β). It equals x·I_x(α, β) − m·I_x(α + 1, β),
 * whose two terms cancel far below the mean; null where the series would not settle within MAX_TERMS. Pure.
 */

import type { BetaShape, UnitPoint } from "./beta-quadrature-math";
import { logBeta } from "./special-functions";

// The series is summed only where it settles within this many terms (`termsToSettle`).
export const MAX_TERMS = 1000;

/** ρ, a bound on the ratio of consecutive c_n: x(α + β + n − 1)/(α + n) falls toward x when β > 1 and stays below x when β < 1. */
const ratioBound = (x: number, { alpha, beta }: BetaShape): number => x * Math.max(1, (alpha + beta) / (alpha + 1));

/** How many terms bring the tail below two doubles' spacings of the first term at ratio ρ: term N + k is at most
 *  ρ^k (1 + k/N) of term N, since each weight (m + (1 − m) n)/(α + n) grows at most as n; null past MAX_TERMS or ρ ≥ 1. */
export function termsToSettle(rho: number): number | null {
  if (!(rho < 1)) return null;
  const terms = Math.ceil(Math.log((Number.EPSILON * (1 - rho)) / MAX_TERMS) / Math.log(rho));
  return terms <= MAX_TERMS ? Math.max(terms, 1) : null;
}

/** Σ_{n=1}^{terms} c_n (m + (1 − m) n)/(α + n); each ratio is formed before c_n is scaled by it, so a tiny x beside
 *  a huge α + β does not underflow c_n on the way. */
function seriesSum(x: number, { alpha, beta }: BetaShape, terms: number): number {
  // 1 − m from β itself: 1 − m loses its digits where m rounds toward 1.
  const [mean, complementMean] = [alpha / (alpha + beta), beta / (alpha + beta)];
  return Array.from({ length: terms }, (_, index) => index + 1).reduce(
    (state, n) => ({
      c: state.c * ((x * (alpha + beta + n - 1)) / (alpha + n)),
      sum: state.sum + (state.c * (mean + complementMean * n)) / (alpha + n),
    }),
    { c: 1, sum: 0 },
  ).sum;
}

/** E[max(x − pB, 0)] at A's point x by the positive series; null where the series is not taken. */
export function lossBelowMean({ x: rounded, logX, logComplement }: UnitPoint, b: BetaShape): number | null {
  // Past t ≈ −709.8 a logit point's x reads 0 though ln x is kept, and a subnormal x is still a double from it.
  const x = rounded > 0 ? rounded : Math.exp(logX);
  const terms = termsToSettle(ratioBound(x, b));
  if (!(x > 0) || !(x < b.alpha / (b.alpha + b.beta)) || terms === null) return null;
  const front = Math.exp((b.alpha + 1) * logX + b.beta * logComplement - logBeta(b.alpha + 1, b.beta) - Math.log(b.alpha + b.beta));
  const loss = front * seriesSum(x, b, terms);
  return Number.isFinite(loss) ? loss : null;
}
