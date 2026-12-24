/**
 * INTEG.TEXT's rule for a polynomial p times √q or over √q, for a quadratic q = c·x² + b·x + a with exact coefficients:
 * ∫p/√q = R(x)·√q + λ·J and ∫p·√q the same for p·q (quadratic-root-math.ts), with J = ∫dx/√q written so it has a value
 * wherever the body's √q does, for D = b² − 4ac, v = (2cx + b)/√|D| and k = √|4c/D|, √q kept over the body's own q:
 * - c > 0, D < 0: ASINH(v)/√c;
 * - c > 0, D > 0: SIGN(v)·LN(|v| + k·√q)/√c, sign(v)·acosh|v|/√c with √(v² − 1) = k·√q, so no square root of v² − 1;
 * - c < 0, D > 0: 2·ATAN(w/(1 + k·√q))/√(−c) for w = −v, the half-angle form of ASIN(w)/√(−c) with √(1 − w²) = k·√q,
 *   so a w that rounds just past ±1 where q is 0 still has a value;
 * and no J for D = 0, nor for c < 0 with D < 0, where √q is nowhere real. Pure: it only builds expressions with the
 * writer it is given.
 */

import type { Fraction } from "./rational-math";
import { rootReduction } from "./quadratic-root-math";
import { divide, fraction, isZero, multiply, negate, ONE, polyMultiply, polyScale, subtract, type RationalPolynomial } from "./rational-polynomial-math";
import { balancedSum, type ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";
import { floatOf, powerParts } from "./symbolic-float";
import { fractionExpr, rootFraction, written } from "./symbolic-integral-table";

// The degree of p·q the reduction takes at most, as repeated integration by parts does.
const MAX_ROOT_DEGREE = 50;
const HALF = fraction(1n, 2n);
const MINUS_ONE = negate(ONE);

export interface QuadraticRootTools {
  algebra: ExactWriter;
  mentions: (node: Expr) => boolean;
  /** A node in x as an exact polynomial with coefficients below 10^15, else null. */
  polynomialOf: (node: Expr) => RationalPolynomial | null;
  /** A polynomial as an expression, highest power first; null past 10^15. */
  polynomial: (p: RationalPolynomial) => Expr | null;
  /** An exponent free of x, exactly; null where it is whole but the engine's is not. */
  exponentOf: (node: Expr) => Fraction | null;
}

/** √q (sign 1) or 1/√q (sign −1) of a quadratic q, with the body's q node. */
interface RootFactor {
  q: RationalPolynomial;
  inner: Expr;
  sign: 1 | -1;
}

const isSqrtCall = (node: Expr): node is Expr & { kind: "call" } => node.kind === "call" && node.name.toUpperCase() === "SQRT" && node.args.length === 1;

/** Whether the exponent is `expected`, exactly and as the engine evaluates it. */
function isExactly(tools: QuadraticRootTools, exponent: Expr, expected: Fraction): boolean {
  const exact = tools.exponentOf(exponent);
  const value = exact === null ? null : floatOf(exponent);
  return exact !== null && isZero(subtract(exact, expected)) && value === Number(expected.numerator) / Number(expected.denominator);
}

const halfSign = (tools: QuadraticRootTools, exponent: Expr): 1 | -1 | 0 =>
  isExactly(tools, exponent, HALF) ? 1 : isExactly(tools, exponent, negate(HALF)) ? -1 : 0;

const flipped = (factor: RootFactor | null): RootFactor | null => (factor === null ? null : { ...factor, sign: factor.sign === 1 ? -1 : 1 });

/** SQRT(q), q^(1/2), POWER(q, 1/2) or q^(−1/2) of a quadratic q in x, or any of them to the power −1; else null. */
export function rootFactorOf(tools: QuadraticRootTools, node: Expr): RootFactor | null {
  const [base, exponent] = powerParts(node) ?? [node, null];
  if (exponent !== null && isExactly(tools, exponent, MINUS_ONE)) return flipped(rootFactorOf(tools, base));
  const [inner, sign]: [Expr | undefined, 1 | -1 | 0] =
    exponent === null ? [isSqrtCall(base) ? base.args[0] : undefined, 1] : [base, halfSign(tools, exponent)];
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
  const { exact, written: root } = rootOf(tools.algebra, s);
  const coefficient = fractionExpr(tools.algebra, exact === null ? scale : divide(scale, exact));
  if (coefficient === null || root === null) return null;
  const scaled = tools.algebra.multiply(coefficient, node);
  return exact === null ? tools.algebra.divide(scaled, root) : scaled;
}

/** v = (2cx + b)/√|D| as an expression, or w = −v for c < 0. */
function vOf(tools: QuadraticRootTools, [, b = ONE, c = ONE]: RationalPolynomial, magnitude: Fraction): Expr | null {
  const slope = polyScale([b, multiply(fraction(2n), c)], c.numerator < 0n ? MINUS_ONE : ONE);
  const { exact, written: root } = rootOf(tools.algebra, magnitude);
  if (exact !== null) return tools.polynomial(polyScale(slope, divide(ONE, exact)));
  const top = tools.polynomial(slope);
  return top === null || root === null ? null : tools.algebra.divide(top, root);
}

/** The call J is written with, over v (w for c < 0), before its 1/√|c|. */
function baseCall(tools: QuadraticRootTools, factor: RootFactor, v: Expr, discriminant: Fraction): Expr | null {
  const { algebra } = tools;
  const [, , c = ONE] = factor.q;
  if (c.numerator > 0n && discriminant.numerator < 0n) return algebra.call("ASINH", v);
  const ratio = divide(multiply(fraction(4n), c), discriminant);
  const k = rootOf(algebra, ratio.numerator < 0n ? negate(ratio) : ratio).written;
  const kRoot = k === null ? null : algebra.multiply(k, algebra.call("SQRT", factor.inner));
  if (kRoot === null) return null;
  if (c.numerator < 0n) return algebra.multiply(algebra.number(2), algebra.call("ATAN", algebra.divide(v, algebra.add(algebra.number(1), kRoot))));
  return algebra.multiply(algebra.call("SIGN", v), algebra.call("LN", algebra.add(algebra.call("ABS", v), kRoot)));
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
  const fits = reduced.length - 1 <= MAX_ROOT_DEGREE && reduced.every((coefficient) => written(coefficient) !== null);
  const reduction = fits ? rootReduction(reduced, factor.q) : null;
  if (reduction === null || reduced.length === 0 || written(reduction.lambda) === null) return null;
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

/** ∫p/√q or ∫p·√q for an exact polynomial p over 1/√q or √q; else null. */
export function quadraticRootQuotient(tools: QuadraticRootTools, top: Expr, divisor: Expr): Expr | null {
  const factor = flipped(rootFactorOf(tools, divisor));
  const p = factor === null ? null : tools.polynomialOf(top);
  return factor === null || p === null || p.length === 0 ? null : rootIntegral(tools, factor, p);
}
