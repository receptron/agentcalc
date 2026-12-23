/**
 * The greatest common divisor of two polynomials with rational coefficients, settled first modulo a prime: a common
 * factor over the rationals stays one modulo any prime that divides no denominator and neither leading coefficient,
 * so a constant gcd there proves the two coprime without the exact remainders, whose coefficients grow with the
 * degree. Only where the prime finds a common factor is the exact gcd worked out. Pure.
 */

import { gcdMod, inverseMod, mod, trimMod } from "./modular-polynomial-math";
import type { Fraction } from "./rational-math";
import { ONE, polyGcd, type RationalPolynomial } from "./rational-polynomial-math";

// The largest prime below 2^26, so every product of two residues is an exact double.
const PRIME = 67108859;
const BIG_PRIME = BigInt(PRIME);

const residue = (n: bigint): number => Number(((n % BIG_PRIME) + BIG_PRIME) % BIG_PRIME);

/** The coefficient modulo PRIME, null where PRIME divides its denominator. */
function coefficientMod({ numerator, denominator }: Fraction): number | null {
  const below = residue(denominator);
  return below === 0 ? null : mod(residue(numerator) * inverseMod(below, PRIME), PRIME);
}

/** The polynomial modulo PRIME with its degree kept, else null. */
function polynomialMod(p: RationalPolynomial): number[] | null {
  const coefficients = p.map(coefficientMod);
  if (!coefficients.every((c): c is number => c !== null)) return null;
  const reduced = trimMod(coefficients);
  return reduced.length === p.length ? reduced : null;
}

/** Whether the prime proves a and b coprime; false where it cannot tell. */
export function provedCoprime(a: RationalPolynomial, b: RationalPolynomial): boolean {
  const [left, right] = [polynomialMod(a), polynomialMod(b)];
  return left !== null && right !== null && gcdMod(left, right, PRIME).length === 1;
}

/** The monic gcd of a and b, as polyGcd answers it. */
export const commonFactor = (a: RationalPolynomial, b: RationalPolynomial): RationalPolynomial => (provedCoprime(a, b) ? [ONE] : polyGcd(a, b));
