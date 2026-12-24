/**
 * ∫p(x)/√q dx for a polynomial p and a quadratic q = c·x² + b·x + a, by the reduction
 * ∫p/√q = R(x)·√q + λ·∫dx/√q with deg R = deg p − 1, found from p = R′·q + R·q′/2 + λ (differentiate R·√q). Matching
 * the coefficient of xᵏ: c·k·rₖ₋₁ + b·(k + ½)·rₖ + a·(k + 1)·rₖ₊₁ = pₖ, solved from the top power down, and λ from k = 0.
 * ∫p·√q is the same reduction of p·q. Exact fractions throughout. Pure.
 */

import type { Fraction } from "./rational-math";
import { add, divide, fraction, isZero, multiply, subtract, trim, ZERO, type RationalPolynomial } from "./rational-polynomial-math";

const HALF = fraction(1n, 2n);

export interface RootReduction {
  /** R, lowest power first. */
  r: Fraction[];
  /** λ, the multiple of ∫dx/√q left over. */
  lambda: Fraction;
}

const coefficient = (p: readonly Fraction[], k: number): Fraction => p[k] ?? ZERO;

/** rₖ₋₁ from pₖ and the two coefficients of R above it. */
function nextDown(p: RationalPolynomial, q: RationalPolynomial, r: readonly Fraction[], k: number): Fraction {
  const [a = ZERO, b = ZERO, c = ZERO] = q;
  const fromB = multiply(b, add(fraction(BigInt(k)), HALF));
  const fromA = multiply(a, fraction(BigInt(k + 1)));
  const rest = add(multiply(fromB, coefficient(r, k)), multiply(fromA, coefficient(r, k + 1)));
  return divide(subtract(coefficient(p, k), rest), multiply(c, fraction(BigInt(k))));
}

/** R and λ with ∫p/√q = R·√q + λ·∫dx/√q; null when q is not of degree 2. */
export function rootReduction(p: RationalPolynomial, q: RationalPolynomial): RootReduction | null {
  const [a = ZERO, b = ZERO, c = ZERO] = q;
  if (q.length !== 3 || isZero(c)) return null;
  const degree = p.length - 1;
  const r = Array.from({ length: Math.max(degree, 0) }, () => ZERO);
  Array.from({ length: degree }, (_, i) => degree - i).forEach((k) => {
    r[k - 1] = nextDown(p, q, r, k);
  });
  const lambda = subtract(subtract(coefficient(p, 0), multiply(multiply(b, HALF), coefficient(r, 0))), multiply(a, coefficient(r, 1)));
  return { r: trim(r), lambda };
}
