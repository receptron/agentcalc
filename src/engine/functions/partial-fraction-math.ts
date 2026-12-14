/**
 * APART's rule: the partial-fraction decomposition of N/D over the rationals, as sympy's apart. The
 * polynomial part is N div D; the proper rest, reduced to lowest terms, splits over D = c·Π fᵢ^mᵢ (fᵢ the
 * irreducible primitive factors over the integers) into Aᵢ/fᵢ^mᵢ with Aᵢ = (R/c)·Qᵢ⁻¹ mod fᵢ^mᵢ, Qᵢ = D/(c·fᵢ^mᵢ)
 * (the Chinese remainder theorem, by the extended Euclidean algorithm), and each Aᵢ expanded in powers of fᵢ:
 * Aᵢ = Σ Bⱼfᵢʲ gives the terms Bⱼ/fᵢ^(mᵢ−j) with deg Bⱼ < deg fᵢ. A factor of degree two or more is kept whole,
 * with a numerator of lower degree, as sympy does. Pure.
 */

import type { Fraction } from "./rational-math";
import { factorPrimitive, rationalContent, type IntegerFactor } from "./integer-polynomial-factor-math";
import {
  divide,
  fraction,
  ONE,
  polyDivide,
  polyExtendedGcd,
  polyGcd,
  polyMultiply,
  polyPower,
  polyScale,
  type RationalPolynomial,
} from "./rational-polynomial-math";

export interface PartialFraction {
  numerator: Fraction[];
  base: Fraction[];
  power: number;
}

const asRational = (f: readonly bigint[]): Fraction[] => f.map((c) => fraction(c));

/** A expanded in powers of f: the Bⱼ with A = Σ Bⱼfʲ, j = 0 … count − 1. */
function adicDigits(a: RationalPolynomial, f: RationalPolynomial, count: number): Fraction[][] {
  const state = { rest: [...a] };
  return Array.from({ length: count }, () => {
    const { quotient, remainder } = polyDivide(state.rest, f);
    state.rest = quotient;
    return remainder;
  });
}

/** The terms of R/D for deg R < deg D, R and D coprime; null when D cannot be factored in time. */
function properTerms(remainder: RationalPolynomial, denominator: RationalPolynomial): PartialFraction[] | null {
  const { content, primitive } = rationalContent(denominator);
  const factors = factorPrimitive(primitive);
  if (factors === null) return null;
  const scaled = polyScale(remainder, divide(ONE, content));
  const whole = asRational(primitive);
  return factors.flatMap(({ factor, multiplicity }: IntegerFactor) => {
    const base = asRational(factor);
    const power = polyPower(base, multiplicity);
    const cofactor = polyDivide(whole, power).quotient;
    const { s } = polyExtendedGcd(cofactor, power);
    const share = polyDivide(polyMultiply(scaled, s), power).remainder;
    return adicDigits(share, base, multiplicity)
      .map((numerator, j) => ({ numerator, base, power: multiplicity - j }))
      .filter((term) => term.numerator.length > 0)
      .toReversed();
  });
}

/** N/D as its polynomial part (a term over the base 1) and partial fractions; null when D cannot be factored in time. */
export function partialFractions(numerator: RationalPolynomial, denominator: RationalPolynomial): PartialFraction[] | null {
  const { quotient, remainder } = polyDivide(numerator, denominator);
  const polynomialPart: PartialFraction[] = quotient.length > 0 ? [{ numerator: quotient, base: [ONE], power: 1 }] : [];
  if (remainder.length === 0) return polynomialPart;
  const common = polyGcd(remainder, denominator);
  const terms = properTerms(polyDivide(remainder, common).quotient, polyDivide(denominator, common).quotient);
  return terms === null ? null : [...polynomialPart, ...terms];
}
