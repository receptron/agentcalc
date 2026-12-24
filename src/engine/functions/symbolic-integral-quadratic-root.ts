/**
 * INTEG.TEXT's rule for a polynomial p times √q or over √q, for a quadratic q = c·x² + b·x + a with exact coefficients:
 * ∫p/√q = R(x)·√q + λ·J and ∫p·√q the same for p·q (quadratic-root-math.ts), with J = ∫dx/√q in the form that has a value
 * wherever √q does, for D = b² − 4ac and v = (2cx + b)/√|D|:
 * - c > 0, D < 0: ASINH(v)/√c;
 * - c > 0, D > 0: SIGN(v)·LN(|v| + √(4c/D)·√q)/√c, which is SIGN(v)·acosh|v|/√c written over the body's own √q, so it
 *   needs no √(v² − 1) that rounding could leave negative;
 * - c < 0, D > 0: ASIN(−v)/√(−c);
 * and no answer for D = 0 or for c < 0 with D < 0, where √q is nowhere a real number. √q is written over the body's own q.
 * Pure: it only builds expressions with the writer it is given.
 */

import type { Fraction } from "./rational-math";
import { divide, fraction, isZero, multiply, negate, ONE, polyMultiply, polyScale, subtract, type RationalPolynomial } from "./rational-polynomial-math";
import { rootReduction } from "./quadratic-root-math";
import { balancedSum, type ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";
import { powerParts } from "./symbolic-float";
import { fractionExpr, rootFraction } from "./symbolic-integral-table";

// The degree of p·q the reduction takes at most, as repeated integration by parts does.
const MAX_ROOT_DEGREE = 50;
const HALF = fraction(1n, 2n);

export interface QuadraticRootTools {
  algebra: ExactWriter;
  mentions: (node: Expr) => boolean;
  /** A node in x as an exact polynomial with coefficients below 10^15, else null. */
  polynomialOf: (node: Expr) => RationalPolynomial | null;
  /** A polynomial as an expression, highest power first; null past 10^15. */
  polynomial: (p: RationalPolynomial) => Expr | null;
  /** An exponent free of x, exactly; null where it is whole but the engine's is not. */
  exponentOf: (node: Expr) => Fraction | null;
  /** A constant free of x as the engine evaluates it; else null. */
  valueOf: (node: Expr) => number | null;
}

/** √q (sign 1) or 1/√q (sign −1) of a quadratic q, with the body's q node. */
interface RootFactor {
  q: RationalPolynomial;
  inner: Expr;
  sign: 1 | -1;
}

const isSqrtCall = (node: Expr): node is Expr & { kind: "call" } => node.kind === "call" && node.name.toUpperCase() === "SQRT" && node.args.length === 1;

/** The exponent as ±1/2 (or −1 over SQRT), exactly and as the engine evaluates it; else null. */
function signOf(tools: QuadraticRootTools, exponent: Expr, expected: Fraction): boolean {
  const exact = tools.exponentOf(exponent);
  const value = tools.valueOf(exponent);
  return exact !== null && value !== null && isZero(subtract(exact, expected)) && value === Number(expected.numerator) / Number(expected.denominator);
}

/** SQRT(q), q^(1/2), POWER(q, 1/2), q^(−1/2) or SQRT(q)^(−1) of a quadratic q in x; else null. */
export function rootFactorOf(tools: QuadraticRootTools, node: Expr): RootFactor | null {
  const parts = powerParts(node);
  const [base, exponent] = parts ?? [node, null];
  const viaSqrt = isSqrtCall(base) && (exponent === null || signOf(tools, exponent, negate(ONE)));
  const sign = exponent === null ? 1 : viaSqrt ? -1 : signOf(tools, exponent, HALF) ? 1 : signOf(tools, exponent, negate(HALF)) ? -1 : 0;
  const [inner] = viaSqrt && isSqrtCall(base) ? base.args : exponent !== null ? [base] : [];
  const q = inner === undefined || sign === 0 || !tools.mentions(inner) ? null : tools.polynomialOf(inner);
  return inner === undefined || q?.length !== 3 || sign === 0 ? null : { q, inner, sign };
}

/** √s for a constant s > 0: a fraction where s is a square of one, else SQRT(s) written. */
function rootOf(algebra: ExactWriter, s: Fraction): { exact: Fraction | null; written: Expr | null } {
  const exact = rootFraction(s);
  const inside = fractionExpr(algebra, s);
  return { exact, written: exact !== null ? fractionExpr(algebra, exact) : inside === null ? null : algebra.call("SQRT", inside) };
}

/** e/√s: the fraction folded in where √s is one, else e divided by SQRT(s). */
function overRoot(tools: QuadraticRootTools, scale: Fraction, node: Expr, s: Fraction): Expr | null {
  const { exact, written } = rootOf(tools.algebra, s);
  const coefficient = fractionExpr(tools.algebra, exact === null ? scale : divide(scale, exact));
  if (coefficient === null || written === null) return null;
  const scaled = tools.algebra.multiply(coefficient, node);
  return exact === null ? tools.algebra.divide(scaled, written) : scaled;
}

/** v = (2cx + b)/√|D| as an expression, or −v for c < 0 so ASIN takes it unsigned. */
function vOf(tools: QuadraticRootTools, [, b = ONE, c = ONE]: RationalPolynomial, magnitude: Fraction): Expr | null {
  const slope = polyScale([b, multiply(fraction(2n), c)], c.numerator < 0n ? negate(ONE) : ONE);
  const { exact } = rootOf(tools.algebra, magnitude);
  if (exact !== null) return tools.polynomial(polyScale(slope, divide(ONE, exact)));
  const top = tools.polynomial(slope);
  const root = rootOf(tools.algebra, magnitude).written;
  return top === null || root === null ? null : tools.algebra.divide(top, root);
}

/** The call J is written with, over v, before its 1/√|c|. */
function baseCall(tools: QuadraticRootTools, factor: RootFactor, v: Expr, discriminant: Fraction): Expr | null {
  const { algebra } = tools;
  const [, , c = ONE] = factor.q;
  if (c.numerator < 0n) return algebra.call("ASIN", v);
  if (discriminant.numerator < 0n) return algebra.call("ASINH", v);
  const k = rootOf(algebra, divide(multiply(fraction(4n), c), discriminant)).written;
  if (k === null) return null;
  const size = algebra.add(algebra.call("ABS", v), algebra.multiply(k, algebra.call("SQRT", factor.inner)));
  return algebra.multiply(algebra.call("SIGN", v), algebra.call("LN", size));
}

/** λ·∫dx/√q, or null where √q is nowhere real, D = 0, or a number is past 10^15. */
function baseIntegral(tools: QuadraticRootTools, factor: RootFactor, lambda: Fraction): Expr | null {
  const [a = ONE, b = ONE, c = ONE] = factor.q;
  const discriminant = subtract(multiply(b, b), multiply(fraction(4n), multiply(a, c)));
  if (isZero(discriminant) || (c.numerator < 0n && discriminant.numerator < 0n)) return null;
  const magnitude = discriminant.numerator < 0n ? negate(discriminant) : discriminant;
  const v = vOf(tools, factor.q, magnitude);
  const call = v === null ? null : baseCall(tools, factor, v, discriminant);
  return call === null ? null : overRoot(tools, lambda, call, c.numerator < 0n ? negate(c) : c);
}

/** ∫p·√q (sign 1) or ∫p/√q (sign −1) as R·√q + λ·J; null past the degree cap, 10^15 or where J has no form. */
export function rootIntegral(tools: QuadraticRootTools, factor: RootFactor, p: RationalPolynomial): Expr | null {
  const reduced = factor.sign === 1 ? polyMultiply(p, factor.q) : p;
  const reduction = reduced.length - 1 > MAX_ROOT_DEGREE ? null : rootReduction(reduced, factor.q);
  if (reduction === null || reduced.length === 0) return null;
  const { algebra } = tools;
  const r = reduction.r.length === 0 ? null : tools.polynomial(reduction.r);
  const lead = r === null ? null : algebra.multiply(r, algebra.call("SQRT", factor.inner));
  const base = isZero(reduction.lambda) ? null : baseIntegral(tools, factor, reduction.lambda);
  if ((reduction.r.length > 0 && lead === null) || (!isZero(reduction.lambda) && base === null)) return null;
  return balancedSum(
    algebra,
    [lead, base].filter((term): term is Expr => term !== null),
  );
}

export interface QuadraticRootProductTools extends QuadraticRootTools {
  /** The factors other than the one at `taken`, multiplied, as an exact nonzero polynomial; else null. */
  rest: (varying: Expr[], taken: number) => RationalPolynomial | null;
}

/** ∫ of factors in x, one of them √q or 1/√q and the rest an exact polynomial (none for a lone factor); else null. */
export function quadraticRootProduct(tools: QuadraticRootProductTools, varying: Expr[]): Expr | null {
  const read = varying.map((node) => rootFactorOf(tools, node));
  const taken = read.findIndex((factor) => factor !== null);
  const factor = read[taken];
  if (factor === undefined || factor === null || read.some((other, k) => k !== taken && other !== null)) return null;
  const p = varying.length === 1 ? [ONE] : tools.rest(varying, taken);
  return p === null ? null : rootIntegral(tools, factor, p);
}

/** ∫p/√q for an exact polynomial p over √q written as SQRT(q) or q^(1/2); else null. */
export function quadraticRootQuotient(tools: QuadraticRootTools, top: Expr, divisor: Expr): Expr | null {
  const factor = rootFactorOf(tools, divisor);
  const p = factor?.sign === 1 ? tools.polynomialOf(top) : null;
  return factor === null || p === null || p.length === 0 ? null : rootIntegral(tools, { ...factor, sign: -1 }, p);
}
