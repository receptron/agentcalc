/**
 * The regularized incomplete gamma for a large shape near its mean, by Temme's uniform asymptotic
 * expansion as R's `ppois_asymp` writes it: the normal tail at the signed root s = ±√(2k·(−ln(1 + d) + d)),
 * d = (λ − k)/k, plus a correction in powers of 1/k. The series and continued fraction there need on the
 * order of √k terms and lose digits to the front factor's cancellation.
 */

import { log1pmx } from "./log1pmx";

// Temme's coefficients, as R's ppois_asymp has them (index 0 unused).
const COEFFICIENTS_A = [0, 2 / 3, -4 / 135, 8 / 2835, 16 / 8505, -8992 / 12629925, -334144 / 492567075, 698752 / 1477701225];
const COEFFICIENTS_B = [0, 1 / 12, 1 / 288, -139 / 51840, -571 / 2488320, 163879 / 209018880, 5246819 / 75246796800, -534703531 / 902961561600];
const SQRT_2PI = Math.sqrt(2 * Math.PI);
// R's region for the expansion: outside it the series and continued fraction are accurate.
const NEAR_FACTOR = 0.8;
const NEAR_OFFSET = 50;

/** Whether R takes the asymptotic expansion for P(a, x): x at least 1 and fairly near a. */
export function isNearMean(a: number, x: number): boolean {
  if (!(x >= 1) || !Number.isFinite(x)) return false;
  const shapeAbove = x <= a - 1 && x < NEAR_FACTOR * (a + NEAR_OFFSET);
  const pointAbove = a - 1 < x && a < NEAR_FACTOR * (x + NEAR_OFFSET);
  return !shapeAbove && !pointAbove;
}

/** The correction's numerator: Σ (r₁ᵢ·Aᵢ + r₂ᵢ·Bᵢ), each rᵢ an incomplete-gamma-like sum in 1/k. */
function correctionSum(k: number, pt: number, root: number): number {
  const state = { sum: 0, first: Math.sqrt(k), firstTerm: Math.sqrt(k), second: root, secondTerm: root };
  for (let i = 1; i < COEFFICIENTS_A.length; i += 1) {
    state.sum += state.first * (COEFFICIENTS_A[i] ?? 0) + state.second * (COEFFICIENTS_B[i] ?? 0);
    state.firstTerm *= pt / i;
    state.secondTerm *= (2 * pt) / (2 * i + 1);
    state.first = state.first / k + state.firstTerm;
    state.second = state.second / k + state.secondTerm;
  }
  return state.sum;
}

/** k + Σ Bᵢ / k^(i−1): the correction's denominator. */
function correctionDenominator(k: number): number {
  return COEFFICIENTS_B.slice(1).reduce((state, coefficient) => ({ sum: state.sum + state.scale * coefficient, scale: state.scale / k }), { sum: k, scale: 1 })
    .sum;
}

/** Q(k + 1, λ) (`upper` false: P(Poisson(λ) ≤ k)) or P(k + 1, λ) (`upper` true), for a large k near λ.
 *  `normalUpper` is the standard normal's upper tail. */
export function poissonAsymptotic(k: number, lambda: number, upper: boolean, normalUpper: (z: number) => number): number {
  const difference = lambda - k;
  const pt = -log1pmx(difference / k);
  // √2·√k·√pt rather than √(2k·pt): 2k overflows for a shape near the largest number.
  const root = Math.sign(difference) * Math.SQRT2 * Math.sqrt(k) * Math.sqrt(pt);
  const denominator = upper ? -correctionDenominator(k) : correctionDenominator(k);
  const density = Math.exp(-0.5 * root * root) / SQRT_2PI;
  const tail = upper ? normalUpper(-root) : normalUpper(root);
  return tail + (correctionSum(k, pt, root) / denominator) * density;
}
