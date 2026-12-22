/**
 * The pieces INTEG.TEXT's rules share (symbolic-integral.ts, symbolic-integral-substitution.ts): exact coefficients,
 * written only below 10^15 so the engine reads back the number written, the antiderivatives that cycle, and the power
 * rule over a written base. Pure: it only builds expressions with the writer it is given.
 */

import type { Fraction } from "./rational-math";
import { divide, fraction, isZero } from "./rational-polynomial-math";
import type { ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";
import { floatOf } from "./symbolic-float";
import { LARGEST_WRITTEN } from "./symbolic-rational-reader";

export const fits = (n: bigint): boolean => (n < 0n ? -n : n) <= LARGEST_WRITTEN;

/** q, or null when its numerator or denominator reaches 10^15. */
export const written = (q: Fraction): Fraction | null => (fits(q.numerator) && fits(q.denominator) ? q : null);

/** √n for a perfect square n ≥ 0, else null. */
function integerRoot(n: bigint): bigint | null {
  if (!fits(n)) return null;
  const guess = BigInt(Math.round(Math.sqrt(Number(n))));
  return [guess - 1n, guess, guess + 1n].find((root) => root >= 0n && root * root === n) ?? null;
}

/** √q as a fraction when q is the square of one, else null. */
export function rootFraction(q: Fraction): Fraction | null {
  const [top, bottom] = [integerRoot(q.numerator), integerRoot(q.denominator)];
  return top === null || bottom === null ? null : fraction(top, bottom);
}

/** A fraction as an expression, n or the quotient n/d; null past 10^15. */
export function fractionExpr(algebra: ExactWriter, q: Fraction): Expr | null {
  if (!fits(q.numerator) || !fits(q.denominator)) return null;
  const top = algebra.number(Number(q.numerator));
  return q.denominator === 1n ? top : algebra.divide(top, algebra.number(Number(q.denominator)));
}

/** c·node with c an exact fraction, built without folding so no number is rounded; null when c is too long to write. */
export function scaled(algebra: ExactWriter, c: Fraction, node: Expr): Expr | null {
  if (c.numerator === c.denominator) return node;
  if (c.numerator === -c.denominator) return algebra.negate(node);
  const coefficient = fractionExpr(algebra, c);
  return coefficient === null ? null : algebra.store.arithmetic("*", coefficient, node);
}

/** The j-th antiderivative of g(u) in u, as ±G(u): the functions whose antiderivatives cycle. */
export const CYCLES: Readonly<Record<string, readonly (readonly [string, 1 | -1])[]>> = {
  EXP: [["EXP", 1]],
  SIN: [
    ["COS", -1],
    ["SIN", -1],
    ["COS", 1],
    ["SIN", 1],
  ],
  COS: [
    ["SIN", 1],
    ["COS", -1],
    ["SIN", -1],
    ["COS", 1],
  ],
  SINH: [
    ["COSH", 1],
    ["SINH", 1],
  ],
  COSH: [
    ["SINH", 1],
    ["COSH", 1],
  ],
};

/** base·base^exponent, keeping the exponent as written so an odd root of a negative base has the value the engine gives. */
export const timesPower = (algebra: ExactWriter, base: Expr, exponent: Expr): Expr =>
  algebra.store.arithmetic("*", base, algebra.store.arithmetic("^", base, exponent));

export const TWO_THIRDS = fraction(2n, 3n);

/** u^(3/2), the power in ∫SQRT(u) = (2/3)·u^(3/2). */
export const threeHalvesPower = (algebra: ExactWriter, u: Expr): Expr => algebra.power(u, algebra.divide(algebra.number(3), algebra.number(2)));

/** c^u/LN(c), the antiderivative of c^u in u, over the base and exponent as written. */
export const exponentialOver = (algebra: ExactWriter, base: Expr, exponent: Expr): Expr =>
  algebra.store.arithmetic("/", algebra.store.arithmetic("^", base, exponent), algebra.store.call("LN", [base]));

/** tᵐ⁺¹ at t = base, with raised = m + 1 and `written` the text of base^raised for a raised that is not whole. */
export interface RaisedPower {
  base: Expr;
  raised: Fraction;
  written: () => Expr;
  /** m + 1 as the engine computes m, where the exponent is one constant (constantValue); else null. */
  evaluated: number | null;
}

/** 1 + sign·e for the engine's value of the exponent e, or null where e is not one constant (constantValue). */
export function evaluatedRaise(exponent: Expr | null, sign: 1 | -1): number | null {
  const e = exponent === null ? 1 : floatOf(exponent);
  return e === null ? null : 1 + sign * e;
}

// The text's slope is the body's times (m + 1 as the engine has it)/(m + 1 exact): kept within this of 1, relative.
const RAISED_AGREEMENT = 1e-10;

/**
 * Whether m + 1 exact and as the engine computes it agree: within RAISED_AGREEMENT, as dividing by m + 1 magnifies what
 * rounding left in m, and equal where the engine's is whole, as a whole power's parity decides a negative base's sign.
 */
function raiseAgrees(raised: Fraction, evaluated: number): boolean {
  const exact = Number(raised.numerator) / Number(raised.denominator);
  if (Number.isInteger(evaluated) && evaluated !== exact) return false;
  return Math.abs(evaluated - exact) <= RAISED_AGREEMENT * Math.abs(exact);
}

/** scale·∫tᵐ dt at t = base: LN(ABS(base)) for raised = 0, base^raised for a whole raised, else the written power over raised; null past 10^15. */
export function powerIntegral(algebra: ExactWriter, { base, raised, written: power, evaluated }: RaisedPower, scale: Fraction): Expr | null {
  if (isZero(raised)) return scaled(algebra, scale, algebra.call("LN", algebra.call("ABS", base)));
  if (evaluated !== null && !raiseAgrees(raised, evaluated)) return null;
  const whole = raised.denominator === 1n ? fractionExpr(algebra, raised) : null;
  if (raised.denominator === 1n && whole === null) return null;
  return scaled(algebra, divide(scale, raised), whole === null ? power() : algebra.power(base, whole));
}
