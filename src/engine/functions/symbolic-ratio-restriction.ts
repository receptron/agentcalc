/**
 * Where a part read as a ratio of polynomials is an error although its exact ratio has a value: the zeros of every
 * divisor and of every base raised to a whole power from 0 or below inside it (x/x is 1 over 1, yet #DIV/0! at 0). The
 * restriction is kept as one square-free polynomial with those zeros, and a ratio is used for a text only where its own
 * reduced divisor has every one of them, so the text is an error wherever the body is. Pure.
 */

import { ONE, polyDerivative, polyDivide, polyGcd, polyMultiply, type RationalPolynomial } from "./rational-polynomial-math";
import type { Expr } from "./symbolic-expression";

/** The reading the restriction needs: a part's exact ratio, or null where it is none. */
export interface RatioParts {
  top: RationalPolynomial;
  bottom: RationalPolynomial;
}

/** A restriction past the reader's degree limit, which no divisor the reader keeps can hold. */
export const TOO_WIDE = "too wide";
export type Restriction = RationalPolynomial | typeof TOO_WIDE;

const NONE: RationalPolynomial = [ONE];

const isConstant = (p: RationalPolynomial): boolean => p.length <= 1;
const quotientOf = (p: RationalPolynomial, divisor: RationalPolynomial): RationalPolynomial => polyDivide(p, divisor).quotient;

/** p with each zero once, monic; a constant (or 0, read only where the reader declines it) has none. */
function squareFree(p: RationalPolynomial): RationalPolynomial {
  if (isConstant(p)) return NONE;
  return quotientOf(p, polyGcd(p, polyDerivative(p)));
}

/** The square-free polynomial with the zeros of both, TOO_WIDE past `maxDegree`. */
export function joined(a: Restriction, b: Restriction, maxDegree: number): Restriction {
  if (a === TOO_WIDE || b === TOO_WIDE) return TOO_WIDE;
  const both = polyMultiply(a, quotientOf(b, polyGcd(a, b)));
  return both.length - 1 > maxDegree ? TOO_WIDE : both;
}

/** The zeros of a polynomial the engine divides by or raises to a whole power from 0 or below. */
export const zerosOf = (p: RationalPolynomial, maxDegree: number): Restriction => joined(NONE, squareFree(p), maxDegree);

/**
 * Whether the ratio's reduced divisor has every zero of the restriction: only then is a text built from that ratio an
 * error wherever the part is. A zero without a real root counts too, as the engine's rounded divisor can still be 0 there.
 */
export function keepsRestriction(ratio: RatioParts, restriction: Restriction): boolean {
  if (restriction === TOO_WIDE) return false;
  const reduced = ratio.top.length === 0 ? NONE : quotientOf(ratio.bottom, polyGcd(ratio.top, ratio.bottom));
  return isConstant(quotientOf(restriction, polyGcd(restriction, reduced)));
}

/** A whole exponent's value when the exponent reads as one, else null. */
export type WholeExponent = (exponent: Expr) => bigint | null;

export interface RestrictionReading {
  isVarying: (node: Expr) => boolean;
  read: (node: Expr) => RatioParts | null;
  wholeExponent: WholeExponent;
  maxDegree: number;
}

/** The zeros a power adds: its base's top where the exponent is a whole number from 0 or below (0⁰ and 0⁻ⁿ are errors). */
function powerZeros(reading: RestrictionReading, base: Expr, exponent: Expr): Restriction {
  const n = reading.wholeExponent(exponent);
  const ratio = reading.read(base);
  return n === null || n > 0n || ratio === null ? NONE : zerosOf(ratio.top, reading.maxDegree);
}

/** The zeros a node adds to its parts': a divisor's top, a power's base. */
function ownZeros(reading: RestrictionReading, node: Expr): Restriction {
  if (node.kind === "call") {
    const [base, exponent] = node.args;
    const isPower = node.name.toUpperCase() === "POWER" && base !== undefined && exponent !== undefined;
    return isPower ? powerZeros(reading, base, exponent) : NONE;
  }
  if (node.kind !== "arithmetic") return NONE;
  if (node.operator === "^") return powerZeros(reading, node.left, node.right);
  const divisor = node.operator === "/" ? reading.read(node.right) : null;
  return divisor === null ? NONE : zerosOf(divisor.top, reading.maxDegree);
}

/** Each node's restriction, from its own zeros and its parts'; a part free of x has none. */
export function restrictionOf(reading: RestrictionReading, children: (node: Expr) => readonly Expr[]): (node: Expr) => Restriction {
  const memo = new Map<Expr, Restriction>();
  const of = (node: Expr): Restriction => {
    const known = memo.get(node);
    if (known !== undefined) return known;
    const own = reading.isVarying(node) ? ownZeros(reading, node) : NONE;
    const restriction = reading.isVarying(node) ? children(node).reduce((sofar, child) => joined(sofar, of(child), reading.maxDegree), own) : NONE;
    memo.set(node, restriction);
    return restriction;
  };
  return of;
}
