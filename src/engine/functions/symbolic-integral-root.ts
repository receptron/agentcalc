/**
 * INTEG.TEXT's rule for a polynomial p times a power g = u^e of a linear u = a·x + b whose exponent e is an exact
 * constant that is not whole (`SQRT(u)` as e = 1/2): with p(x) = Σ cₖuᵏ in t = u,
 * ∫p·g = Σ cₖ/((k + e + 1)·a) · u^(k+1)·g. The body's own g is kept as written, so the text has a value wherever the
 * body does, an odd root of a negative u included, within the floating-point limits docs/functions.md states. Pure.
 */

import { composedWithLinear } from "./inverse-integral-math";
import type { PartsRule } from "./symbolic-integral-inverse";
import { divide, fraction, isZero, negate, ONE, add, type RationalPolynomial } from "./rational-polynomial-math";
import type { Fraction } from "./rational-math";
import type { ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";
import { powerParts } from "./symbolic-float";
import { powerIntegral, written } from "./symbolic-integral-table";

const SQUARE_ROOT_EXPONENT = fraction(1n, 2n);

export interface RootTools {
  algebra: ExactWriter;
  /** u as [b, a] for a linear u = a·x + b with exact coefficients, else null. */
  linearOf: (u: Expr) => RationalPolynomial | null;
  /** A constant free of x, exactly, as the engine would read it; else null. */
  constantOf: (node: Expr) => Fraction | null;
  /** A constant free of x as the engine evaluates it; else null. */
  valueOf: (node: Expr) => number | null;
}

interface RootFactor {
  u: Expr;
  line: RationalPolynomial;
  exponent: Fraction;
  /** e as the engine evaluates it. */
  evaluated: number;
  /** g as the body writes it. */
  written: Expr;
}

const isWhole = (q: Fraction): boolean => q.denominator === 1n;

/** SQRT(u), or u^e or POWER(u, e), of a linear u with e exact and not whole; else null. */
function rootFactorOf(tools: RootTools, node: Expr): RootFactor | null {
  if (node.kind === "call" && node.name.toUpperCase() === "SQRT" && node.args.length === 1) {
    const [u] = node.args;
    const line = u === undefined ? null : tools.linearOf(u);
    return u === undefined || line === null ? null : { u, line, exponent: SQUARE_ROOT_EXPONENT, evaluated: 1 / 2, written: node };
  }
  const parts = powerParts(node);
  if (parts === null) return null;
  const [u, raised] = parts;
  const [line, exponent, evaluated] = [tools.linearOf(u), tools.constantOf(raised), tools.valueOf(raised)];
  // An exponent the engine computes as whole is left to the other rules, whatever its exact value.
  if (line === null || exponent === null || evaluated === null || isWhole(exponent) || Number.isInteger(evaluated)) return null;
  return { u, line, exponent, evaluated, written: node };
}

/** u^(k+1)·g, u kept as the body writes it. */
function raisedTimesRoot(algebra: ExactWriter, { u, written }: RootFactor, k: number): Expr {
  const power = k === 0 ? u : algebra.store.arithmetic("^", u, algebra.number(k + 1));
  return algebra.store.arithmetic("*", power, written);
}

/** −(c·t) for a term written (−c)·t, so a sum writes it as a subtraction. */
const liftedSign = (algebra: ExactWriter, term: Expr): Expr =>
  term.kind === "arithmetic" && term.operator === "*" && term.left.kind === "negate"
    ? algebra.negate(algebra.store.arithmetic("*", term.left.operand, term.right))
    : term;

/** cₖ·∫uᵏ·g dx for one coefficient of p in t = u; null past 10^15 or where the engine's exponent disagrees. */
function termIntegral(algebra: ExactWriter, factor: RootFactor, c: Fraction, k: number): Expr | null {
  const [, slope = ONE] = factor.line;
  const raised = add(factor.exponent, fraction(BigInt(k + 1)));
  const written = (): Expr => raisedTimesRoot(algebra, factor, k);
  const term = powerIntegral(algebra, { base: factor.u, raised, written, evaluated: factor.evaluated + k + 1 }, divide(c, slope));
  return term === null ? null : liftedSign(algebra, term);
}

/** ∫p·g for the polynomial p, highest power of u first; null where a term is, or x or p in u is past 10^15. */
function rootTimesPolynomial(algebra: ExactWriter, factor: RootFactor, p: RationalPolynomial): Expr | null {
  const [intercept = fraction(0n), slope = ONE] = factor.line;
  const xInU = [negate(divide(intercept, slope)), divide(ONE, slope)];
  const inU = composedWithLinear(p, xInU);
  if ([...xInU, ...inU].some((c) => written(c) === null)) return null;
  const terms = inU.map((c, k) => (isZero(c) ? undefined : termIntegral(algebra, factor, c, k))).filter((term) => term !== undefined);
  if (terms.length === 0 || terms.some((term) => term === null)) return null;
  return terms.toReversed().reduce<Expr>((sum, term) => (term === null ? sum : algebra.add(sum, term)), algebra.number(0));
}

/** ∫p·g(u) as a rule over p for g a non-whole power of a linear u; else null. */
export function rootPartsRule(tools: RootTools, node: Expr): PartsRule | null {
  const factor = rootFactorOf(tools, node);
  return factor === null ? null : (p) => rootTimesPolynomial(tools.algebra, factor, p);
}
