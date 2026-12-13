/**
 * Exact polynomials over the rationals, coefficients lowest degree first, each a fraction of BigInts in
 * lowest terms with a positive denominator. The zero polynomial is the empty list; every other one ends in
 * a non-zero coefficient. Long division, Euclid's gcd (monic) and its extended form, as any algebra text
 * gives them (Knuth, TAOCP vol. 2, §4.6.1). Pure.
 */

import type { Fraction } from "./rational-math";

export type RationalPolynomial = readonly Fraction[];

/** The non-negative greatest common divisor. */
export const bigGcd = (a: bigint, b: bigint): bigint => {
  const state = { a: a < 0n ? -a : a, b: b < 0n ? -b : b };
  while (state.b !== 0n) [state.a, state.b] = [state.b, state.a % state.b];
  return state.a;
};

/** n/d in lowest terms, the denominator positive; d ≠ 0. */
export function fraction(numerator: bigint, denominator = 1n): Fraction {
  const divisor = bigGcd(numerator, denominator) || 1n;
  const sign = denominator < 0n ? -1n : 1n;
  return { numerator: (sign * numerator) / divisor, denominator: (sign * denominator) / divisor };
}

export const ZERO: Fraction = { numerator: 0n, denominator: 1n };
export const ONE: Fraction = { numerator: 1n, denominator: 1n };
export const isZero = (q: Fraction): boolean => q.numerator === 0n;
export const add = (a: Fraction, b: Fraction): Fraction => fraction(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator);
export const negate = (a: Fraction): Fraction => ({ numerator: -a.numerator, denominator: a.denominator });
export const subtract = (a: Fraction, b: Fraction): Fraction => add(a, negate(b));
export const multiply = (a: Fraction, b: Fraction): Fraction => fraction(a.numerator * b.numerator, a.denominator * b.denominator);
/** a / b for b ≠ 0. */
export const divide = (a: Fraction, b: Fraction): Fraction => fraction(a.numerator * b.denominator, a.denominator * b.numerator);

/** p without its trailing zero coefficients. */
export function trim(p: readonly Fraction[]): Fraction[] {
  const last = p.findLastIndex((q) => !isZero(q));
  return p.slice(0, last + 1);
}

export const degree = (p: RationalPolynomial): number => p.length - 1;
export const leading = (p: RationalPolynomial): Fraction => p.at(-1) ?? ZERO;

export function polyAdd(a: RationalPolynomial, b: RationalPolynomial): Fraction[] {
  return trim(Array.from({ length: Math.max(a.length, b.length) }, (_, k) => add(a[k] ?? ZERO, b[k] ?? ZERO)));
}

export const polyScale = (p: RationalPolynomial, factor: Fraction): Fraction[] => trim(p.map((q) => multiply(q, factor)));

export const polySubtract = (a: RationalPolynomial, b: RationalPolynomial): Fraction[] => polyAdd(a, polyScale(b, negate(ONE)));

export function polyMultiply(a: RationalPolynomial, b: RationalPolynomial): Fraction[] {
  if (a.length === 0 || b.length === 0) return [];
  const product = Array.from({ length: a.length + b.length - 1 }, () => ZERO);
  a.forEach((p, i) => b.forEach((q, j) => (product[i + j] = add(product[i + j] ?? ZERO, multiply(p, q)))));
  return trim(product);
}

/** The quotient and remainder of a by b ≠ 0. */
export function polyDivide(a: RationalPolynomial, b: RationalPolynomial): { quotient: Fraction[]; remainder: Fraction[] } {
  const remainder = [...a];
  const quotient = Array.from({ length: Math.max(a.length - b.length + 1, 0) }, () => ZERO);
  for (let shift = a.length - b.length; shift >= 0; shift -= 1) {
    const factor = divide(remainder[shift + b.length - 1] ?? ZERO, leading(b));
    quotient[shift] = factor;
    b.forEach((q, k) => (remainder[shift + k] = subtract(remainder[shift + k] ?? ZERO, multiply(factor, q))));
  }
  return { quotient: trim(quotient), remainder: trim(remainder) };
}

/** p divided by its leading coefficient; the zero polynomial stays zero. */
export const monic = (p: RationalPolynomial): Fraction[] => (p.length === 0 ? [] : polyScale(p, divide(ONE, leading(p))));

/** The monic greatest common divisor; gcd(0, 0) = 0. */
export function polyGcd(a: RationalPolynomial, b: RationalPolynomial): Fraction[] {
  const state = { a: monic(a), b: monic(b) };
  while (state.b.length > 0) [state.a, state.b] = [state.b, monic(polyDivide(state.a, state.b).remainder)];
  return state.a;
}

/** s and t with s·a + t·b = gcd(a, b) (monic), for a and b not both zero. */
export function polyExtendedGcd(a: RationalPolynomial, b: RationalPolynomial): { s: Fraction[]; t: Fraction[]; gcd: Fraction[] } {
  const state: Record<"r0" | "r1" | "s0" | "s1" | "t0" | "t1", Fraction[]> = { r0: [...a], r1: [...b], s0: [ONE], s1: [], t0: [], t1: [ONE] };
  while (state.r1.length > 0) {
    const { quotient, remainder } = polyDivide(state.r0, state.r1);
    [state.r0, state.r1] = [state.r1, remainder];
    [state.s0, state.s1] = [state.s1, polySubtract(state.s0, polyMultiply(quotient, state.s1))];
    [state.t0, state.t1] = [state.t1, polySubtract(state.t0, polyMultiply(quotient, state.t1))];
  }
  const scale = divide(ONE, leading(state.r0));
  return { s: polyScale(state.s0, scale), t: polyScale(state.t0, scale), gcd: polyScale(state.r0, scale) };
}

export const polyDerivative = (p: RationalPolynomial): Fraction[] => trim(p.slice(1).map((q, k) => multiply(q, fraction(BigInt(k + 1)))));

export function polyPower(p: RationalPolynomial, exponent: number): Fraction[] {
  return Array.from({ length: exponent }).reduce<Fraction[]>((power) => polyMultiply(power, p), [ONE]);
}
