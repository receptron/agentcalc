/**
 * The incomplete beta continued fraction 1 / (1 + d₁ / (1 + d₂ / …)) for a first shape p near the largest number.
 * Its even coefficients m(q − m) y / ((p + 2m − 1)(p + 2m)) are of order 1 / p², below the smallest double, yet they
 * count: each meets the product of two levels 1 + d_odd of order 1 / p. Contracted to its even part,
 * 1 / (L₀ − n₁ / (L₁ − n₂ / …)) with L_k = 1 + d_(2k) + d_(2k+1) and n_k = d_(2k−1) d_(2k), and every level scaled by
 * p, both the levels p L_k and the numerators p² n_k are of order 1 and the fraction is p / (p L₀ − p² n₁ / …).
 */

import { oddCoefficient } from "./beta-fraction-coefficients-math";

const EPSILON = 1e-16;
const MAX_ITERATIONS = 2000;
const SMALLEST_INVERTIBLE = 1 / Number.MAX_VALUE;
const TINY = 1e-300;

const guard = (value: number): number => (Math.abs(value) < SMALLEST_INVERTIBLE ? TINY : value);

/** p times the m-th even coefficient over p again, p² m(q − m) y / ((p + 2m − 1)(p + 2m)), as ratios near 1. */
function scaledEvenSquared(m: number, y: number, p: number, q: number): number {
  return m * (q - m) * y * (p / (p + 2 * m - 1)) * (p / (p + 2 * m));
}

/** p (1 + d_odd) for m ≥ 1 from the complement c = 1 − y: the constant and c terms of the regrouped level, each times p. */
function scaledOddLevel(m: number, complement: number, p: number, q: number): number {
  const constant = (p / (p + 2 * m)) * (2 * m + 1 - q) + (m * (3 * m + 2 - q)) / (p + 2 * m);
  const slope = ((p + m) / (p + 2 * m)) * ((p + q + m) / (p + 2 * m + 1));
  return constant * (p / (p + 2 * m + 1)) + slope * (p * complement);
}

/** The level p L_k and numerator p² n_k of the contracted fraction, k ≥ 1. */
function contractedTerms(k: number, y: number, complement: number, p: number, q: number): { level: number; numerator: number } {
  const evenSquared = scaledEvenSquared(k, y, p, q);
  const level = scaledOddLevel(k, complement, p, q) + evenSquared / p;
  return { level, numerator: oddCoefficient(k - 1, y, p, q) * evenSquared };
}

/** The fraction of I_y(p, q) = y^p (1 − y)^q / (p B(p, q)) · it, for p beyond the square root of the largest number. */
export function betaFractionHugeFirstShape(y: number, complement: number, p: number, q: number): number {
  const first = guard((p / (p + 1)) * ((p + q) * complement + 1 - q));
  const state = { c: first, d: 0, result: first };
  for (let k = 1; k <= MAX_ITERATIONS; k += 1) {
    const { level, numerator } = contractedTerms(k, y, complement, p, q);
    state.d = 1 / guard(level - numerator * state.d);
    state.c = guard(level - numerator / state.c);
    const step = state.c * state.d;
    state.result *= step;
    if (Math.abs(step - 1) < EPSILON) break;
  }
  return p / state.result;
}
