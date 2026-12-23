/**
 * The greatest common divisor of two polynomials with rational coefficients within a bounded amount of work, settled
 * first modulo a prime: a common factor over the rationals stays one modulo any prime that divides no denominator and
 * neither leading coefficient, so a constant gcd there proves the two coprime. Elsewhere the exact remainders are
 * worked out while their coefficients stay within MAX_REMAINDER_BITS and a budget shared by every gcd of one call
 * lasts, and the answer is null past either. Pure but for the budget each gcd draws down.
 */

import { gcdMod, inverseMod, mod, trimMod } from "./modular-polynomial-math";
import type { Fraction } from "./rational-math";
import { monic, ONE, polyDivide, type RationalPolynomial } from "./rational-polynomial-math";

// The largest prime below 2^26, so every product of two residues is an exact double.
const PRIME = 67108859;
// Far above the remainders of the polynomials a rule integrates, far below where the exact remainders take seconds.
const MAX_REMAINDER_BITS = 512;
// Far above the remainders the integrals the rules answer work out, far below a second of them in one call.
const MAX_REMAINDER_WORK = 2_000_000;

/** The exact-remainder work one call has left, shared by every gcd it settles. */
export interface RemainderBudget {
  work: number;
}

export const remainderBudget = (): RemainderBudget => ({ work: MAX_REMAINDER_WORK });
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

const bitLength = (n: bigint): number => (n < 0n ? -n : n).toString(2).length;
const coefficientBits = (p: RationalPolynomial): number =>
  Math.max(0, ...p.map(({ numerator, denominator }) => Math.max(bitLength(numerator), bitLength(denominator))));

/** One remainder step's work: the quotient's terms, each a pass over the divisor's coefficients. */
const stepWork = (dividend: RationalPolynomial, divisor: RationalPolynomial): number =>
  Math.max(1, dividend.length - divisor.length + 1) * divisor.length * Math.max(1, coefficientBits(divisor));

/** polyGcd's monic remainder sequence, null once a coefficient passes MAX_REMAINDER_BITS or a step the budget. */
export function boundedGcd(a: RationalPolynomial, b: RationalPolynomial, budget: RemainderBudget): RationalPolynomial | null {
  const state = { a: monic(a), b: monic(b) };
  while (state.b.length > 0) {
    const work = stepWork(state.a, state.b);
    if (coefficientBits(state.b) > MAX_REMAINDER_BITS || work > budget.work) return null;
    budget.work -= work;
    [state.a, state.b] = [state.b, monic(polyDivide(state.a, state.b).remainder)];
  }
  return state.a;
}

/** The monic gcd of a and b, as polyGcd answers it, or null where the bounded work cannot settle it. */
export const commonFactor = (a: RationalPolynomial, b: RationalPolynomial, budget: RemainderBudget): RationalPolynomial | null =>
  provedCoprime(a, b) ? [ONE] : boundedGcd(a, b, budget);
