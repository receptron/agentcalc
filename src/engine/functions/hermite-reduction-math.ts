/**
 * Hermite's reduction of ∫p/Dᵐ, D squarefree and m ≥ 2, to a rational part Σ Nₖ/Dᵏ and ∫r/D. With s·D + t·D′ = 1,
 * T = p·t mod D and S = (p − T·D′)/D give p = S·D + T·D′, so ∫p/Dᵐ = −T/((m − 1)·Dᵐ⁻¹) + ∫(S + T′/(m − 1))/Dᵐ⁻¹; each
 * step lowers the power by one, every number exact. Pure.
 */

import {
  divide,
  fraction,
  isZero,
  ONE,
  polyAdd,
  polyDerivative,
  polyDivide,
  polyExtendedGcd,
  polyMultiply,
  polyScale,
  polySubtract,
  type RationalPolynomial,
} from "./rational-polynomial-math";
import type { Fraction } from "./rational-math";

/** numerator/Dᵖᵒʷᵉʳ, one term of the rational part. */
export interface RationalTerm {
  numerator: Fraction[];
  power: number;
}

export interface HermiteReduction {
  /** The rational part, one term per power from m − 1 down to 1; a term whose numerator is 0 is left out. */
  rational: RationalTerm[];
  /** r in the ∫r/D left over, deg r < deg D. */
  remainder: Fraction[];
}

interface Cofactor {
  /** t with s·D + t·D′ = 1. */
  t: Fraction[];
  derivative: Fraction[];
}

/** t with s·D + t·D′ = 1, or null where D and D′ share a factor (D is not squarefree). */
function cofactorOf(denominator: RationalPolynomial): Cofactor | null {
  const derivative = polyDerivative(denominator);
  const { t, gcd } = polyExtendedGcd(denominator, derivative);
  const [unit] = gcd;
  return gcd.length === 1 && unit !== undefined && !isZero(unit) ? { t: polyScale(t, divide(ONE, unit)), derivative } : null;
}

/** One step: ∫p/Dᵐ = −T/((m − 1)Dᵐ⁻¹) + ∫(S + T′/(m − 1))/Dᵐ⁻¹, as that term and the next numerator. */
function step(p: RationalPolynomial, denominator: RationalPolynomial, cofactor: Cofactor, power: number): { term: RationalTerm; next: Fraction[] } {
  const T = polyDivide(polyMultiply(p, cofactor.t), denominator).remainder;
  const S = polyDivide(polySubtract(p, polyMultiply(T, cofactor.derivative)), denominator).quotient;
  const share = fraction(1n, BigInt(power - 1));
  return { term: { numerator: polyScale(T, fraction(-1n, BigInt(power - 1))), power: power - 1 }, next: polyAdd(S, polyScale(polyDerivative(T), share)) };
}

/** ∫p/Dᵐ as Σ Nₖ/Dᵏ + ∫r/D, for deg p < m·deg D, D squarefree of degree 1 or more and an integer m ≥ 1; else null. */
export function hermiteReduction(p: RationalPolynomial, denominator: RationalPolynomial, power: number): HermiteReduction | null {
  if (denominator.length < 2 || !Number.isInteger(power) || power < 1 || p.length > power * (denominator.length - 1)) return null;
  const cofactor = cofactorOf(denominator);
  if (cofactor === null) return null;
  const powers = Array.from({ length: power - 1 }, (_, k) => power - k);
  return powers.reduce<HermiteReduction>(
    (reduced, m) => {
      const { term, next } = step(reduced.remainder, denominator, cofactor, m);
      return { rational: term.numerator.length === 0 ? reduced.rational : [...reduced.rational, term], remainder: next };
    },
    { rational: [], remainder: [...p] },
  );
}
