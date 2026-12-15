/**
 * INTEG.TEXT's rule for an inverse function f of a linear u = a·x + b, alone or times a polynomial p, by parts:
 * ∫p·f(u) = P·f(u) − ∫P·a·f′(u), P = ∫p, the remaining integral worked exactly (inverse-integral-math.ts).
 * - LN, LOG and LOG10: P̃·f(u) − k·∫P̃/(x − r), with k = 1 for LN and 1/LN(base) for LOG (base 10 when left out) and LOG10;
 * - ATAN (f′ = 1/(1 + u²)) and ATANH (f′ = 1/(1 − u²)): P·f(u) − ∫a·P/(1 ± u²), a ratio of polynomials;
 * - ASIN and ACOS (f′ = ±1/√(1 − u²)) and ASINH (1/√(u² + 1)): (P − λ)·f(u) ∓ S(u)·√w(u).
 * The call is kept as the body writes it, so the text has a value exactly where f(u) does. Pure.
 */

import { composedWithLinear, integratedPolynomial, logParts, rootParts } from "./inverse-integral-math";
import type { Fraction } from "./rational-math";
import { divide, fraction, negate, ONE, polyAdd, polyMultiply, polyScale, ZERO, type RationalPolynomial } from "./rational-polynomial-math";
import type { ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";

const LOG_BASE = 10;
const MINUS_ONE = fraction(-1n);

export interface InverseTools {
  algebra: ExactWriter;
  mentions: (node: Expr) => boolean;
  /** u as [b, a] for a linear u = a·x + b with exact coefficients, else null. */
  linearOf: (u: Expr) => RationalPolynomial | null;
  /** p as an expression in x; null when a coefficient is past 10^15. */
  polynomial: (p: RationalPolynomial) => Expr | null;
  /** ∫top/bottom in x, or null when no rule applies. */
  ratioIntegral: (top: RationalPolynomial, bottom: RationalPolynomial) => Expr | null;
}

/** ∫p·f(u) for the polynomial p, or null. */
export type PartsRule = (p: RationalPolynomial) => Expr | null;

interface RootShape {
  epsilon: Fraction;
  delta: Fraction;
  sign: Fraction;
}

// w = 1 + ε·u² in f′ = 1/w.
const RATIONAL_EPSILONS: Readonly<Record<string, Fraction>> = { ATAN: ONE, ATANH: MINUS_ONE };

// f′ = sign/√w, w = ε·u² + δ.
const ROOT_SHAPES: Readonly<Record<string, RootShape>> = {
  ASIN: { epsilon: MINUS_ONE, delta: ONE, sign: ONE },
  ACOS: { epsilon: MINUS_ONE, delta: ONE, sign: MINUS_ONE },
  ASINH: { epsilon: ONE, delta: ONE, sign: ONE },
};

/** ε·u² + δ as a polynomial in x, for u = line. */
const widthOf = (line: RationalPolynomial, epsilon: Fraction, delta: Fraction): RationalPolynomial =>
  polyAdd([delta], polyScale(polyMultiply(line, line), epsilon));

/** ∫p·k·LN(u) = P̃·call − k·∫P̃/(x − r), with `scale` = 1/k (null for k = 1). */
function logRule(tools: InverseTools, call: Expr, line: RationalPolynomial, scale: Expr | null): PartsRule {
  const { algebra } = tools;
  return (p) => {
    const { shifted, remainder } = logParts(p, line);
    const [factor, rest] = [tools.polynomial(shifted), tools.polynomial(remainder)];
    if (factor === null || rest === null) return null;
    return algebra.subtract(algebra.multiply(factor, call), scale === null ? rest : algebra.divide(rest, scale));
  };
}

/** ∫p·f(u) with f′ = 1/(1 + ε·u²): P·call − ∫a·P/(1 + ε·u²). */
function rationalRule(tools: InverseTools, call: Expr, line: RationalPolynomial, epsilon: Fraction): PartsRule {
  const { algebra } = tools;
  const [, slope = ONE] = line;
  return (p) => {
    const integral = integratedPolynomial(p);
    const factor = tools.polynomial(integral);
    const rest = tools.ratioIntegral(polyScale(integral, slope), widthOf(line, epsilon, ONE));
    return factor === null || rest === null ? null : algebra.subtract(algebra.multiply(factor, call), rest);
  };
}

/** ∫p·f(u) with f′ = sign/√w: (P − λ)·call − sign·S(u)·√w(u), from ∫P(x(t))/√w(t) dt = S·√w + λ·(sign·f). */
function rootRule(tools: InverseTools, call: Expr, line: RationalPolynomial, { epsilon, delta, sign }: RootShape): PartsRule {
  const { algebra } = tools;
  const [intercept = ZERO, slope = ONE] = line;
  const backToX = [negate(divide(intercept, slope)), divide(ONE, slope)];
  return (p) => {
    const integral = integratedPolynomial(p);
    const { root, inverse } = rootParts(composedWithLinear(integral, backToX), epsilon, delta);
    const factor = tools.polynomial(polyAdd(integral, [negate(inverse)]));
    const rootFactor = tools.polynomial(polyScale(composedWithLinear(root, line), sign));
    const width = tools.polynomial(widthOf(line, epsilon, delta));
    if (factor === null || rootFactor === null || width === null) return null;
    return algebra.subtract(algebra.multiply(factor, call), algebra.multiply(rootFactor, algebra.call("SQRT", width)));
  };
}

/** LN of a logarithm's base: none for LN, the base argument or 10 for LOG, 10 for LOG10; undefined for no logarithm or a base in x. */
function logScale(tools: InverseTools, name: string, args: readonly Expr[]): Expr | null | undefined {
  const { algebra } = tools;
  const [, base] = args;
  if (name === "LN" && args.length === 1) return null;
  if ((name === "LOG10" && args.length === 1) || (name === "LOG" && base === undefined)) return algebra.call("LN", algebra.number(LOG_BASE));
  return name === "LOG" && base !== undefined && args.length === 2 && !tools.mentions(base) ? algebra.call("LN", base) : undefined;
}

/** The by-parts rule for an inverse function or logarithm of a linear u, else null. */
export function inversePartsRule(tools: InverseTools, node: Expr): PartsRule | null {
  if (node.kind !== "call") return null;
  const name = node.name.toUpperCase();
  const [u] = node.args;
  const line = u === undefined ? null : tools.linearOf(u);
  if (line === null) return null;
  const scale = logScale(tools, name, node.args);
  if (scale !== undefined) return logRule(tools, node, line, scale);
  if (node.args.length !== 1) return null;
  const epsilon = RATIONAL_EPSILONS[name];
  if (epsilon !== undefined) return rationalRule(tools, node, line, epsilon);
  const shape = ROOT_SHAPES[name];
  return shape === undefined ? null : rootRule(tools, node, line, shape);
}
