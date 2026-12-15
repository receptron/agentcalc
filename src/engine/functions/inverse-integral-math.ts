/**
 * The exact polynomial steps of ∫p·f(u) by parts for an inverse function f of a linear u = a·x + b, with P = ∫p:
 * - f = LN: ∫p·LN(u) = P̃·LN(u) − ∫P̃/(x − r), r = −b/a the root of u and P̃ = P − P(r), so P̃/(x − r) is a polynomial;
 * - f′ = 1/w(t), w = 1 + εt² (ATAN, ATANH): Q = D·w + αt + β, so ∫Q/w dt = ∫D + α/(2ε)·LN(w) + β·f(t);
 * - f′ = 1/√w(t), w = εt² + δ (ASIN, ACOS, ASINH): ∫Q(t)/√w(t) dt = S(t)·√w(t) + λ·f(t), where differentiating
 *   gives S′·w + ε·t·S + λ = Q, solved from the top coefficient down.
 * Every coefficient is an exact fraction. Pure.
 */

import type { Fraction } from "./rational-math";
import {
  add,
  divide,
  fraction,
  multiply,
  ONE,
  polyAdd,
  polyDivide,
  polyMultiply,
  subtract,
  trim,
  ZERO,
  type RationalPolynomial,
} from "./rational-polynomial-math";

/** ∫ Σ cₖxᵏ = Σ cₖxᵏ⁺¹/(k + 1), with no constant term. */
export const integratedPolynomial = (p: RationalPolynomial): Fraction[] => [fraction(0n), ...p.map((c, k) => divide(c, fraction(BigInt(k + 1))))];

/** p(value), by Horner's rule. */
export const polynomialAt = (p: RationalPolynomial, value: Fraction): Fraction => p.reduceRight<Fraction>((sum, c) => add(multiply(sum, value), c), ZERO);

/** p(c₀ + c₁t) as a polynomial in t, by Horner's rule. */
export const composedWithLinear = (p: RationalPolynomial, linear: RationalPolynomial): Fraction[] =>
  p.reduceRight<Fraction[]>((sum, c) => polyAdd(polyMultiply(sum, linear), [c]), []);

export interface LogParts {
  /** P̃ = P − P(r): the factor of LN(u). */
  shifted: Fraction[];
  /** ∫P̃/(x − r): the polynomial subtracted. */
  remainder: Fraction[];
  /** P̃/(x − r), the polynomial integrated into the remainder. */
  quotient: Fraction[];
}

/** ∫p·LN(u) for u = [b, a] (a ≠ 0) as P̃·LN(u) − remainder. */
export function logParts(p: RationalPolynomial, [b = ZERO, a = ZERO]: RationalPolynomial): LogParts {
  const integral = integratedPolynomial(p);
  const root = divide(subtract(ZERO, b), a);
  const shifted = trim(integral.map((c, k) => (k === 0 ? subtract(c, polynomialAt(integral, root)) : c)));
  const { quotient } = polyDivide(shifted, [subtract(ZERO, root), fraction(1n)]);
  return { shifted, remainder: trim(integratedPolynomial(quotient)), quotient };
}

export interface RootParts {
  /** S(t), the factor of √w(t). */
  root: Fraction[];
  /** λ, the factor of f(t). */
  inverse: Fraction;
}

/** ∫Q(t)/√(εt² + δ) dt = S(t)·√(εt² + δ) + λ·f(t), from S′·w + ε·t·S + λ = Q; ε ≠ 0. */
export function rootParts(q: RationalPolynomial, epsilon: Fraction, delta: Fraction): RootParts {
  const n = q.length - 1;
  const coefficients = Array.from<Fraction>({ length: Math.max(n, 0) }).fill(ZERO);
  // Qₘ = ε·m·sₘ₋₁ + δ·(m + 1)·sₘ₊₁ for m ≥ 1, so sₘ₋₁ follows from Qₘ and sₘ₊₁, top down.
  Array.from({ length: Math.max(n, 0) }, (_, k) => n - k).forEach((m) => {
    const above = multiply(delta, multiply(fraction(BigInt(m + 1)), coefficients[m + 1] ?? ZERO));
    coefficients[m - 1] = divide(subtract(q[m] ?? ZERO, above), multiply(epsilon, fraction(BigInt(m))));
  });
  const inverse = subtract(q[0] ?? ZERO, multiply(delta, coefficients[1] ?? ZERO));
  return { root: trim(coefficients), inverse };
}

export interface QuadraticParts {
  /** αt + β, the remainder of Q by w. */
  remainder: Fraction[];
  /** D, the quotient of Q by w. */
  quotient: Fraction[];
  /** ∫D(t). */
  polynomial: Fraction[];
  /** α/(2ε), the factor of LN(w(t)). */
  log: Fraction;
  /** β, the factor of f(t). */
  inverse: Fraction;
}

/** ∫Q(t)/(1 + εt²) dt = ∫D + α/(2ε)·LN(1 + εt²) + β·f(t), f′ = 1/(1 + εt²); ε ≠ 0. */
export function quadraticParts(q: RationalPolynomial, epsilon: Fraction): QuadraticParts {
  const { quotient, remainder } = polyDivide(q, [ONE, ZERO, epsilon]);
  const [beta = ZERO, alpha = ZERO] = remainder;
  return { remainder, quotient, polynomial: trim(integratedPolynomial(quotient)), log: divide(alpha, multiply(fraction(2n), epsilon)), inverse: beta };
}
