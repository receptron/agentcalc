/**
 * INTEG.TEXT's by-parts sum for a polynomial times EXP, SIN, COS, SINH or COSH of a linear u, written nested where the
 * expanded sum Σₖ (−1)ᵏ p⁽ᵏ⁾·Gₖ₊₁(u)/aᵏ⁺¹ would need a coefficient past 10^15 (i!/|a|ⁱ⁺¹ grows past it, as for
 * `x^19*EXP(x)`): monomial by monomial, Iᵢᵏ = ∫xⁱ·Gₖ(u) = xⁱ·Gₖ₊₁(u)/a − (i/a)·Iᵢ₋₁ᵏ⁺¹ and I₀ᵏ = Gₖ₊₁(u)/a, so every
 * number written is a coefficient of p, i/a or ±1/a. Pure: it only builds expressions with the writer it is given.
 */

import type { Fraction } from "./rational-math";
import { divide, fraction, type RationalPolynomial } from "./rational-polynomial-math";
import { balancedSum, type ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";
import { scaled } from "./symbolic-integral-table";

export interface NestedPartsTools {
  algebra: ExactWriter;
  /** xᵏ written plainly: 1, x, or x^k. */
  monomial: (k: number) => Expr;
}

/** g(u) for a function whose antiderivatives cycle: G₁, G₂, … as ±name(u), the cycle repeating. */
export interface CyclingCall {
  cycle: readonly (readonly [string, 1 | -1])[];
  u: Expr;
  slope: Fraction;
}

/** Iᵢᵏ = ∫xⁱ·Gₖ(u), nested; null past 10^15. */
function nestedMonomial(tools: NestedPartsTools, line: CyclingCall, i: number, k: number): Expr | null {
  const { algebra } = tools;
  const [name, sign] = line.cycle[k % line.cycle.length] ?? ["EXP", 1];
  const call = algebra.call(name, line.u);
  const head = scaled(algebra, divide(fraction(BigInt(sign)), line.slope), i === 0 ? call : algebra.multiply(tools.monomial(i), call));
  if (i === 0 || head === null) return head;
  const inner = nestedMonomial(tools, line, i - 1, k + 1);
  const tail = inner === null ? null : scaled(algebra, divide(fraction(BigInt(i)), line.slope), inner);
  return tail === null ? null : algebra.subtract(head, tail);
}

/** ∫p·g(u) as Σ cᵢ·Iᵢ⁰, each Iᵢ⁰ nested; null past 10^15. */
export function nestedParts(tools: NestedPartsTools, p: RationalPolynomial, line: CyclingCall): Expr | null {
  const monomials = p.flatMap((c, i) => (c.numerator === 0n ? [] : [{ c, i }]));
  const terms = monomials.toReversed().map(({ c, i }) => {
    const integral = nestedMonomial(tools, line, i, 0);
    return integral === null ? null : scaled(tools.algebra, c, integral);
  });
  const known = terms.filter((term): term is Expr => term !== null);
  return known.length === terms.length && known.length > 0 ? balancedSum(tools.algebra, known) : null;
}
