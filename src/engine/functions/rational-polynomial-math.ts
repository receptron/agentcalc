/**
 * Exact polynomials over the rationals, coefficients lowest degree first, each a fraction of BigInts in
 * lowest terms with a positive denominator. The zero polynomial is the empty list; every other one ends in
 * a non-zero coefficient. Long division, Euclid's gcd (monic) and its extended form, as any algebra text
 * gives them (Knuth, TAOCP vol. 2, §4.6.1). Pure.
 */

import type { Fraction } from "./rational-math";
import { bigGcd, primitiveGcd, subresultantCofactors } from "./integer-remainder-sequence-math";

export type RationalPolynomial = readonly Fraction[];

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

/** p as whole numbers times a scale: p = scale·integers, the integers without a common factor. */
function integerForm(p: RationalPolynomial): { integers: bigint[]; scale: Fraction } {
  const common = p.reduce((multiple, q) => (multiple / bigGcd(multiple, q.denominator)) * q.denominator, 1n);
  const whole = p.map((q) => (q.numerator * common) / q.denominator);
  const content = whole.reduce((divisor, c) => bigGcd(divisor, c), 0n) || 1n;
  return { integers: whole.map((c) => c / content), scale: fraction(content, common) };
}

/** integers·factor as fractions in lowest terms. */
const scaledIntegers = (integers: readonly bigint[], factor: Fraction): Fraction[] => trim(integers.map((c) => multiply(fraction(c), factor)));

// The longest input the integer route takes: APART's and POLYFACTOR's degree cap, where dense rational Euclid stalls. Past
// it long sparse inputs keep Euclid's cheap quotients, which the integer route's scaling and common denominator lose.
const INTEGER_ROUTE_MOST_TERMS = 61;

/** Whether the gcd of a and b is worked over the integers. */
const takesIntegerRoute = (a: RationalPolynomial, b: RationalPolynomial): boolean => Math.max(a.length, b.length) <= INTEGER_ROUTE_MOST_TERMS;

/** The monic greatest common divisor; gcd(0, 0) = 0. Up to the integer route's length worked over the integers
 *  (integer-remainder-sequence-math.ts), as over the rationals each remainder's coefficients swell into fractions whose
 *  reduction dominates the work; past it by Euclid's algorithm over the rationals. */
export function polyGcd(a: RationalPolynomial, b: RationalPolynomial): Fraction[] {
  return takesIntegerRoute(a, b) ? integerGcd(a, b) : rationalGcd(a, b);
}

function rationalGcd(a: RationalPolynomial, b: RationalPolynomial): Fraction[] {
  const state = { a: monic(a), b: monic(b) };
  while (state.b.length > 0) [state.a, state.b] = [state.b, monic(polyDivide(state.a, state.b).remainder)];
  return state.a;
}

function integerGcd(a: RationalPolynomial, b: RationalPolynomial): Fraction[] {
  const common = primitiveGcd(integerForm(a).integers, integerForm(b).integers);
  return common.length === 0 ? [] : scaledIntegers(common, fraction(1n, common.at(-1) ?? 1n));
}

/** s and t with s·a + t·b = gcd(a, b) (monic), for a and b not both zero: from the subresultant sequence over the
 *  integers, scaled back, or Euclid's over the rationals past the integer route's length or where that sequence
 *  declines. Both give the cofactors of least
 *  degree, and where a and b are multiples of each other both take s = 0 and t = 1/lc(b). */
export function polyExtendedGcd(a: RationalPolynomial, b: RationalPolynomial): { s: Fraction[]; t: Fraction[]; gcd: Fraction[] } {
  return (takesIntegerRoute(a, b) ? integerExtendedGcd(a, b) : null) ?? rationalExtendedGcd(a, b);
}

/** The subresultant route, with a and b swapped so the first has the higher degree; null where it declines. */
function integerExtendedGcd(a: RationalPolynomial, b: RationalPolynomial): { s: Fraction[]; t: Fraction[]; gcd: Fraction[] } | null {
  if (a.length < b.length) {
    const swapped = integerExtendedGcd(b, a);
    return swapped === null ? null : { s: swapped.t, t: swapped.s, gcd: swapped.gcd };
  }
  if (b.length === 0) return null;
  const [first, second] = [integerForm(a), integerForm(b)];
  const sequence = subresultantCofactors(first.integers, second.integers);
  if (sequence === null) return null;
  const byLead = fraction(1n, sequence.r.at(-1) ?? 1n);
  return {
    s: scaledIntegers(sequence.s, divide(byLead, first.scale)),
    t: scaledIntegers(sequence.t, divide(byLead, second.scale)),
    gcd: scaledIntegers(sequence.r, byLead),
  };
}

/** Euclid's extended algorithm over the rationals. */
function rationalExtendedGcd(a: RationalPolynomial, b: RationalPolynomial): { s: Fraction[]; t: Fraction[]; gcd: Fraction[] } {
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
