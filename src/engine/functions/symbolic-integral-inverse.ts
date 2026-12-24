/**
 * INTEG.TEXT's rule for an inverse function f of a linear u = a·x + b, alone or times a nonzero polynomial p, by parts:
 * ∫p·f(u) = P·f(u) − ∫P·a·f′(u), P = ∫p, the remaining integral worked exactly in t = u (inverse-integral-math.ts).
 * - LN, LOG and LOG10: P̃·f(u) − k·∫P̃/(x − r), with k = 1 for LN and 1/LN(base) for LOG (base 10 when left out) and LOG10;
 * - ATAN (f′ = 1/(1 + u²)) and ATANH (f′ = 1/(1 − u²)): (P − β)·f(u) − D̃(u) − α/(2ε)·LN(1 ± u²);
 * - ASIN and ACOS (f′ = ±1/√(1 − u²)), ASINH (1/√(u² + 1)) and ACOSH (1/√(u² − 1)): (P − λ)·f(u) ∓ S(u)·√w(u).
 * The call, and u inside LN(1 ± u²) and √w(u), are kept as the body writes them, so √w(u) and LN(1 ± u²) have a value
 * wherever the body does: as the engine evaluates them, |u| ≤ 1 gives 1 − u² ≥ 0, |u| < 1 gives 1 − u² > 0 and u ≥ 1 gives u² − 1 ≥ 0. Pure.
 */

import { composedWithLinear, integratedPolynomial, logParts, quadraticParts, rootParts } from "./inverse-integral-math";
import type { Fraction } from "./rational-math";
import { divide, fraction, negate, ONE, polyAdd, polyScale, ZERO, type RationalPolynomial } from "./rational-polynomial-math";
import type { ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";
import { LARGEST_WRITTEN } from "./symbolic-rational-reader";

const LOG_BASE = 10;
const MINUS_ONE = fraction(-1n);

export interface InverseTools {
  algebra: ExactWriter;
  mentions: (node: Expr) => boolean;
  /** u as [b, a] for a linear u = a·x + b with exact coefficients, else null. */
  linearOf: (u: Expr) => RationalPolynomial | null;
  /** p as an expression in x; null when a coefficient is past 10^15. */
  polynomial: (p: RationalPolynomial) => Expr | null;
}

/** ∫p·f(u) for the polynomial p, or null. */
export type PartsRule = (p: RationalPolynomial) => Expr | null;

interface LinearArgument {
  call: Expr;
  u: Expr;
  /** u as [b, a]. */
  line: RationalPolynomial;
  /** x as a polynomial in t = u: [−b/a, 1/a]. */
  backToX: RationalPolynomial;
}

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
  ACOSH: { epsilon: ONE, delta: MINUS_ONE, sign: ONE },
};

/** δ + ε·u² written over the body's own u, for ε and δ each ±1: 1 - u^2, u^2 + 1, u^2 - 1. */
function widthOf(algebra: ExactWriter, u: Expr, epsilon: Fraction, delta: Fraction): Expr {
  const square = algebra.power(u, algebra.number(2));
  const constant = algebra.number(delta.numerator < 0n ? -1 : 1);
  return epsilon.numerator < 0n ? algebra.subtract(constant, square) : algebra.add(square, constant);
}

/** Whether the named polynomials keep every numerator and denominator below 10^15, past which a written number reads back rounded. */
const writable = (...polynomials: RationalPolynomial[]): boolean =>
  polynomials.every((p) =>
    p.every(({ numerator, denominator }) => (numerator < 0n ? -numerator : numerator) <= LARGEST_WRITTEN && denominator <= LARGEST_WRITTEN),
  );

/** A polynomial in t = u, written in x. */
const inX = (tools: InverseTools, p: RationalPolynomial, { line }: LinearArgument): Expr | null => tools.polynomial(composedWithLinear(p, line));

/** ∫p·k·LN(u) = P̃·call − k·∫P̃/(x − r), with `scale` = 1/k (null for k = 1). */
function logRule(tools: InverseTools, argument: LinearArgument, scale: Expr | null): PartsRule {
  const { algebra } = tools;
  return (p) => {
    const { shifted, remainder, quotient } = logParts(p, argument.line);
    if (!writable(integratedPolynomial(p), shifted, quotient, remainder)) return null;
    const [factor, rest] = [tools.polynomial(shifted), tools.polynomial(remainder)];
    if (factor === null || rest === null) return null;
    return algebra.subtract(algebra.multiply(factor, argument.call), scale === null ? rest : algebra.divide(rest, scale));
  };
}

/** ∫p·f(u) with f′ = 1/(1 + ε·u²): (P − β)·call − D̃(u) − α/(2ε)·LN(1 + ε·u²). */
function rationalRule(tools: InverseTools, argument: LinearArgument, epsilon: Fraction): PartsRule {
  const { algebra } = tools;
  return (p) => {
    const integral = integratedPolynomial(p);
    const inU = composedWithLinear(integral, argument.backToX);
    const { remainder, quotient, polynomial, log, inverse } = quadraticParts(inU, epsilon);
    if (!writable(integral, inU, remainder, quotient, polynomial, [log, inverse])) return null;
    const factor = tools.polynomial(polyAdd(integral, [negate(inverse)]));
    const rest = inX(tools, polynomial, argument);
    const logFactor = tools.polynomial([log]);
    if (factor === null || rest === null || logFactor === null) return null;
    const logTerm = algebra.multiply(logFactor, algebra.call("LN", widthOf(algebra, argument.u, epsilon, ONE)));
    return algebra.subtract(algebra.subtract(algebra.multiply(factor, argument.call), rest), logTerm);
  };
}

/** ∫p·f(u) with f′ = sign/√w: (P − λ)·call − sign·S(u)·√w(u), from ∫P(x(t))/√w(t) dt = S·√w + λ·(sign·f). */
function rootRule(tools: InverseTools, argument: LinearArgument, { epsilon, delta, sign }: RootShape): PartsRule {
  const { algebra } = tools;
  return (p) => {
    const integral = integratedPolynomial(p);
    const inU = composedWithLinear(integral, argument.backToX);
    const { root, inverse } = rootParts(inU, epsilon, delta);
    if (!writable(integral, inU, root, [inverse])) return null;
    const factor = tools.polynomial(polyAdd(integral, [negate(inverse)]));
    const rootFactor = inX(tools, polyScale(root, sign), argument);
    if (factor === null || rootFactor === null) return null;
    const rootTerm = algebra.multiply(rootFactor, algebra.call("SQRT", widthOf(algebra, argument.u, epsilon, delta)));
    return algebra.subtract(algebra.multiply(factor, argument.call), rootTerm);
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

/** The rule for `name` over its linear argument, else null. */
function ruleFor(tools: InverseTools, name: string, args: readonly Expr[], argument: LinearArgument): PartsRule | null {
  const scale = logScale(tools, name, args);
  if (scale !== undefined) return logRule(tools, argument, scale);
  if (args.length !== 1) return null;
  const epsilon = RATIONAL_EPSILONS[name];
  if (epsilon !== undefined) return rationalRule(tools, argument, epsilon);
  const shape = ROOT_SHAPES[name];
  return shape === undefined ? null : rootRule(tools, argument, shape);
}

/**
 * The by-parts rule for an inverse function or logarithm of a linear u, else null. A zero p is declined, so the
 * answer is #N/A rather than a 0 that has a value where f(u) has none.
 */
export function inversePartsRule(tools: InverseTools, node: Expr): PartsRule | null {
  if (node.kind !== "call") return null;
  const [u] = node.args;
  const line = u === undefined ? null : tools.linearOf(u);
  const [intercept = ZERO, slope = ONE] = line ?? [];
  if (u === undefined || line === null) return null;
  const backToX = [negate(divide(intercept, slope)), divide(ONE, slope)];
  // x = (t − b)/a is worked on the way too, and r = −b/a is the root the LN rule shifts to.
  if (!writable(backToX)) return null;
  const argument = { call: node, u, line, backToX };
  const rule = ruleFor(tools, node.name.toUpperCase(), node.args, argument);
  return rule === null ? null : (p) => (p.length === 0 ? null : rule(p));
}
