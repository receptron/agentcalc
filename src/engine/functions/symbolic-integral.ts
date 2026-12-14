/**
 * INTEG.TEXT's rule table: an antiderivative of a LAMBDA body with respect to one parameter, built through
 * Algebra's simplifying constructors, or null when no rule applies (so the answer is #N/A, never a wrong one).
 * The rules, each a textbook one (Abramowitz & Stegun 3.3 for the table of integrals):
 * - a term free of x is c·x; linearity over +, −, negation and a factor or divisor free of x;
 * - a ratio of polynomials with exact coefficients (a polynomial among them) through APART's partial fractions:
 *   the polynomial part term by term, c/(a·x + b)ᵖ by the power rule, and (n₁x + n₀)/qᵐ for an irreducible
 *   quadratic q to a power of q, a LN and an ATAN (A&S 3.3.16), or for q with irrational real roots a second LN
 *   (A&S 3.3.17), with m > 1 brought down by the reduction formula derived at reciprocalQuadraticPower;
 * - powers of a linear u = a·x + b: uⁿ → uⁿ⁺¹/((n + 1)a), u⁻¹ → LN(ABS(u))/a; c^u → c^u/(a·LN c);
 * - EXP, SIN, COS, SINH, COSH and SQRT of a linear u, divided by a;
 * - a polynomial times EXP, SIN, COS, SINH or COSH of a linear u, by parts repeated:
 *   ∫p·f = Σₖ (−1)ᵏ p⁽ᵏ⁾·Fₖ₊₁, Fⱼ the j-th antiderivative of f.
 * "Linear" is judged on arithmetic alone and "polynomial" by exact reading, so no SIGN, comparison or IF can hide a step.
 * The constant of integration is left out, as sympy leaves it. Pure.
 */

import { partialFractions, type PartialFraction } from "./partial-fraction-math";
import type { Fraction } from "./rational-math";
import { divide, fraction, multiply, negate, ONE, polyDerivative, polyScale, subtract, type RationalPolynomial } from "./rational-polynomial-math";
import { ratioReader, type Ratio, type RatioReader } from "./symbolic-rational-reader";
import { derivative } from "./symbolic-derivative";
import { mentionsOf, type Expr } from "./symbolic-expression";
import type { Algebra } from "./symbolic-simplify";

// Repeated integration by parts takes a polynomial factor of at most this degree.
const MAX_PARTS_DEGREE = 50;
const LARGEST_EXACT = 2n ** 53n;

interface Context {
  algebra: Algebra;
  x: Expr;
  name: string;
  mentions: (node: Expr) => boolean;
  read: RatioReader;
}

type Arithmetic = Expr & { kind: "arithmetic" };
type Polynomial = RationalPolynomial;
type Integrate = (node: Expr) => Expr | null;

const isZero = (node: Expr): boolean => node.kind === "number" && node.value === 0;

/** Built from x by arithmetic alone (anything free of x allowed), so a constant derivative means a straight line. */
function isArithmeticIn(context: Context, node: Expr): boolean {
  if (!context.mentions(node) || node.kind === "variable") return true;
  if (node.kind === "negate") return isArithmeticIn(context, node.operand);
  return node.kind === "arithmetic" && isArithmeticIn(context, node.left) && isArithmeticIn(context, node.right);
}

/** a in u = a·x + b when u is linear in x (its derivative free of x and not 0), else null. */
function slopeOf(context: Context, u: Expr): Expr | null {
  if (!context.mentions(u) || !isArithmeticIn(context, u)) return null;
  const slope = derivative(context.algebra, u, context.name);
  return context.mentions(slope) || isZero(slope) ? null : slope;
}

const fits = (n: bigint): boolean => (n < 0n ? -n : n) <= LARGEST_EXACT;

/** A fraction as an expression, n or the quotient n/d; null past 2^53. */
function fractionExpr(algebra: Algebra, q: Fraction): Expr | null {
  if (!fits(q.numerator) || !fits(q.denominator)) return null;
  const top = algebra.number(Number(q.numerator));
  return q.denominator === 1n ? top : algebra.divide(top, algebra.number(Number(q.denominator)));
}

/** Σ cₖxᵏ as an expression, highest power first; null when a coefficient is past 2^53. */
function polynomialExpr(context: Context, p: Polynomial): Expr | null {
  const { algebra, x } = context;
  const terms = p.map((c, k) => ({ c, k })).filter(({ c }) => c.numerator !== 0n);
  return terms.toReversed().reduce<Expr | null>((sum, { c, k }) => {
    const coefficient = fractionExpr(algebra, c);
    if (sum === null || coefficient === null) return null;
    return algebra.add(sum, algebra.multiply(coefficient, algebra.power(x, algebra.number(k))));
  }, algebra.number(0));
}

/** ∫ Σ cₖxᵏ = Σ cₖxᵏ⁺¹/(k + 1). */
const integratedPolynomial = (p: Polynomial): Polynomial => [fraction(0n), ...p.map((c, k) => divide(c, fraction(BigInt(k + 1))))];

/** k·LN(ABS(u)) or k·LN(u), with k a fraction. */
function scaledLog(context: Context, k: Fraction, u: Expr, absolute: boolean): Expr | null {
  const scale = fractionExpr(context.algebra, k);
  const inner = absolute ? context.algebra.call("ABS", u) : u;
  return scale === null ? null : context.algebra.multiply(scale, context.algebra.call("LN", inner));
}

/** ∫ c/(b₁x + b₀)ᵖ: (c/b₁)·LN|u| for p = 1, else c/(b₁(1 − p))·u^(1 − p). */
function linearTerm(context: Context, term: PartialFraction): Expr | null {
  const [, b1 = ONE] = term.base;
  const c = term.numerator[0] ?? fraction(0n);
  const u = polynomialExpr(context, term.base);
  if (u === null) return null;
  if (term.power === 1) return scaledLog(context, divide(c, b1), u, true);
  const scale = fractionExpr(context.algebra, divide(c, multiply(b1, fraction(BigInt(1 - term.power)))));
  return scale === null ? null : context.algebra.multiply(scale, context.algebra.power(u, context.algebra.number(1 - term.power)));
}

const magnitude = (q: Fraction): Fraction => (q.numerator < 0n ? negate(q) : q);

/** √n for a perfect square n ≥ 0, else null. */
function integerRoot(n: bigint): bigint | null {
  const guess = BigInt(Math.round(Math.sqrt(Number(n))));
  return [guess - 1n, guess, guess + 1n].find((root) => root >= 0n && root * root === n) ?? null;
}

/** √q written exactly when q is a square of a fraction, else as SQRT(q); null past 2^53. */
function rootExpr(algebra: Algebra, q: Fraction): Expr | null {
  const [top, bottom] = [integerRoot(q.numerator), integerRoot(q.denominator)];
  if (top !== null && bottom !== null) return fractionExpr(algebra, fraction(top, bottom));
  const inside = fractionExpr(algebra, q);
  return inside === null ? null : algebra.call("SQRT", inside);
}

/** ∫ 1/q for q = c₂x² + c₁x + c₀ with discriminant D: an ATAN when D < 0, a LN of a ratio when D > 0. */
function reciprocalQuadratic(context: Context, base: Polynomial, discriminant: Fraction): Expr | null {
  const { algebra } = context;
  const slope = polynomialExpr(context, polyDerivative(base));
  const root = rootExpr(algebra, magnitude(discriminant));
  if (slope === null || root === null) return null;
  if (discriminant.numerator < 0n) return algebra.multiply(algebra.divide(algebra.number(2), root), algebra.call("ATAN", algebra.divide(slope, root)));
  const ratio = algebra.divide(algebra.subtract(slope, root), algebra.add(slope, root));
  return algebra.divide(algebra.call("LN", algebra.call("ABS", ratio)), root);
}

/**
 * ∫ 1/qᵐ by the reduction Iₘ = q′/((m − 1)Δ·qᵐ⁻¹) + 2c₂(2m − 3)/((m − 1)Δ)·Iₘ₋₁ with Δ = −D, which follows from
 * differentiating q′/qᵐ⁻¹ and q′² = 4c₂q + D.
 */
function reciprocalQuadraticPower(context: Context, base: Polynomial, power: number, discriminant: Fraction): Expr | null {
  if (power === 1) return reciprocalQuadratic(context, base, discriminant);
  const { algebra } = context;
  const scale = divide(ONE, multiply(fraction(BigInt(power - 1)), negate(discriminant)));
  const following = multiply(scale, multiply(fraction(2n), multiply(base[2] ?? ONE, fraction(BigInt(2 * power - 3)))));
  const [q, slope] = [polynomialExpr(context, base), polynomialExpr(context, polyDerivative(base))];
  const [first, next] = [fractionExpr(algebra, scale), fractionExpr(algebra, following)];
  const rest = reciprocalQuadraticPower(context, base, power - 1, discriminant);
  if (!q || !slope || !first || !next || !rest) return null;
  const lead = algebra.multiply(first, algebra.divide(slope, algebra.power(q, algebra.number(power - 1))));
  return algebra.add(lead, algebra.multiply(next, rest));
}

/** k₁·∫q′/qᵐ: k₁·LN|q| for m = 1 (without ABS where q > 0 throughout), else k₁·q¹⁻ᵐ/(1 − m). */
function derivativePart(context: Context, k1: Fraction, term: PartialFraction, discriminant: Fraction): Expr | null {
  const { algebra } = context;
  const q = polynomialExpr(context, term.base);
  if (q === null) return null;
  const positive = discriminant.numerator < 0n && (term.base[2] ?? ONE).numerator > 0n;
  if (term.power === 1) return scaledLog(context, k1, q, !positive);
  const scale = fractionExpr(algebra, divide(k1, fraction(BigInt(1 - term.power))));
  return scale === null ? null : algebra.multiply(scale, algebra.power(q, algebra.number(1 - term.power)));
}

/** ∫ (n₁x + n₀)/qᵐ for an irreducible quadratic q: (n₁/2c₂)·∫q′/qᵐ + (n₀ − n₁c₁/2c₂)·∫1/qᵐ. */
function quadraticTerm(context: Context, term: PartialFraction): Expr | null {
  const { algebra } = context;
  const [c0 = fraction(0n), c1 = fraction(0n), c2 = ONE] = term.base;
  const [n0 = fraction(0n), n1 = fraction(0n)] = term.numerator;
  const discriminant = subtract(multiply(c1, c1), multiply(fraction(4n), multiply(c2, c0)));
  const k1 = divide(n1, multiply(fraction(2n), c2));
  const k0 = subtract(n0, multiply(k1, c1));
  const logPart = n1.numerator === 0n ? algebra.number(0) : derivativePart(context, k1, term, discriminant);
  const k0Expr = fractionExpr(algebra, k0);
  const inversePart =
    k0.numerator === 0n
      ? algebra.number(0)
      : k0Expr === null
        ? null
        : outside(reciprocalQuadraticPower(context, term.base, term.power, discriminant), (integral) => algebra.multiply(k0Expr, integral));
  return logPart === null || inversePart === null ? null : algebra.add(logPart, inversePart);
}

/** One partial fraction's antiderivative, or null for a base past quadratic. */
function partialFractionTerm(context: Context, term: PartialFraction): Expr | null {
  const degree = term.base.length - 1;
  if (degree === 0) return polynomialExpr(context, integratedPolynomial(polyScale(term.numerator, divide(ONE, term.base[0] ?? ONE))));
  if (degree === 1) return linearTerm(context, term);
  return degree === 2 ? quadraticTerm(context, term) : null;
}

/** ∫ N/D for polynomials with exact numeric coefficients, through APART (a polynomial when D is a number). */
function rationalIntegral(context: Context, { top, bottom }: Ratio): Expr | null {
  const terms = partialFractions(top, bottom);
  if (terms === null) return null;
  return terms.reduce<Expr | null>((sum, term) => {
    const integral = partialFractionTerm(context, term);
    return sum === null || integral === null ? null : context.algebra.add(sum, integral);
  }, context.algebra.number(0));
}

/** f(u)'s antiderivative for a function of one linear argument, before dividing by u's slope. */
const ELEMENTARY: Readonly<Record<string, (algebra: Algebra, u: Expr) => Expr>> = {
  EXP: (algebra, u) => algebra.call("EXP", u),
  SIN: (algebra, u) => algebra.negate(algebra.call("COS", u)),
  COS: (algebra, u) => algebra.call("SIN", u),
  SINH: (algebra, u) => algebra.call("COSH", u),
  COSH: (algebra, u) => algebra.call("SINH", u),
  SQRT: (algebra, u) =>
    algebra.multiply(algebra.divide(algebra.number(2), algebra.number(3)), algebra.power(u, algebra.divide(algebra.number(3), algebra.number(2)))),
};

/** ∫ f(a·x + b) = F(u)/a for the functions in ELEMENTARY. */
function callRule(context: Context, node: Expr & { kind: "call" }): Expr | null {
  const rule = ELEMENTARY[node.name.toUpperCase()];
  const [u] = node.args;
  if (rule === undefined || u === undefined || node.args.length !== 1) return null;
  const slope = slopeOf(context, u);
  return slope === null ? null : context.algebra.divide(rule(context.algebra, u), slope);
}

/** A number written as one: 2, -2 or a quotient of such, else null. */
const numericValue = (node: Expr): number | null => {
  if (node.kind === "number") return node.value;
  if (node.kind === "negate") {
    const operand = numericValue(node.operand);
    return operand === null ? null : -operand;
  }
  const [top, bottom] = node.kind === "arithmetic" && node.operator === "/" ? [numericValue(node.left), numericValue(node.right)] : [null, null];
  return top === null || bottom === null || bottom === 0 ? null : top / bottom;
};

/** ∫ uⁿ for a linear u and a number n: uⁿ⁺¹/((n + 1)a), LN(ABS(u))/a at n = −1. */
function powerOfLinear(context: Context, base: Expr, n: number): Expr | null {
  const { algebra } = context;
  const slope = slopeOf(context, base);
  if (slope === null) return null;
  if (n === -1) return algebra.divide(algebra.call("LN", algebra.call("ABS", base)), slope);
  return algebra.divide(algebra.power(base, algebra.number(n + 1)), algebra.multiply(algebra.number(n + 1), slope));
}

/** ∫ c^u for a constant c (a number only when above 0 and not 1) and a linear u: c^u/(a·LN c). */
function exponentialOfLinear(context: Context, base: Expr, exponent: Expr): Expr | null {
  const value = numericValue(base);
  if (context.mentions(base) || (value !== null && (value <= 0 || value === 1))) return null;
  const slope = slopeOf(context, exponent);
  const { algebra } = context;
  return slope === null ? null : algebra.divide(algebra.power(base, exponent), algebra.multiply(slope, algebra.call("LN", base)));
}

/** ∫ base^exponent. */
function powerRule(context: Context, base: Expr, exponent: Expr): Expr | null {
  const n = numericValue(exponent);
  return n === null ? exponentialOfLinear(context, base, exponent) : powerOfLinear(context, base, n);
}

const nonzeroDerivatives = (p: Polynomial): Polynomial[] => (p.length === 0 ? [] : [p, ...nonzeroDerivatives(polyDerivative(p))]);

/**
 * p, p′, p″, … up to the last before 0, written out; null unless p reads as a polynomial with exact coefficients of
 * degree MAX_PARTS_DEGREE or less. Read exactly rather than differentiated, so p′ never grows past p.
 */
function polynomialDerivatives(context: Context, p: Expr): Expr[] | null {
  const ratio = context.read(p);
  const [divisor] = ratio?.bottom ?? [];
  if (ratio === null || divisor === undefined || ratio.bottom.length !== 1) return null;
  const polynomial = polyScale(ratio.top, divide(ONE, divisor));
  if (polynomial.length - 1 > MAX_PARTS_DEGREE) return null;
  const written = nonzeroDerivatives(polynomial).map((pk) => polynomialExpr(context, pk));
  return written.every((pk) => pk !== null) ? written.filter((pk) => pk !== null) : null;
}

/** f, F₁, F₂, …, F_count: f integrated again and again, or null when a step has no rule. */
function repeatedIntegrals(integrate: Integrate, f: Expr, count: number): Expr[] | null {
  return Array.from({ length: count }).reduce<Expr[] | null>(
    (list) => {
      const next = list === null ? null : integrate(list.at(-1) ?? f);
      return list === null || next === null ? null : [...list, next];
    },
    [f],
  );
}

/** ∫ p·f by parts repeated, for f one of ELEMENTARY other than SQRT of a linear u: Σₖ (−1)ᵏ p⁽ᵏ⁾·Fₖ₊₁. */
function byParts(context: Context, integrate: Integrate, p: Expr, f: Expr): Expr | null {
  if (f.kind !== "call" || f.name.toUpperCase() === "SQRT" || callRule(context, f) === null) return null;
  const derivatives = polynomialDerivatives(context, p);
  const integrals = derivatives === null ? null : repeatedIntegrals(integrate, f, derivatives.length);
  if (derivatives === null || integrals === null) return null;
  const { algebra } = context;
  return derivatives.reduce((sum, pk, k) => {
    const term = algebra.multiply(pk, integrals[k + 1] ?? f);
    return k % 2 === 0 ? algebra.add(sum, term) : algebra.subtract(sum, term);
  }, algebra.number(0));
}

/** ∫ a·b: a factor free of x taken out, else by parts with the polynomial on either side. */
function productRule(context: Context, integrate: Integrate, node: Arithmetic): Expr | null {
  const { algebra, mentions } = context;
  const factors = factorsOf(node);
  const varying = factors.filter(mentions);
  const constant = factors
    .filter((factor) => !mentions(factor))
    .reduce<Expr | null>((product, factor) => (product === null ? factor : algebra.multiply(product, factor)), null);
  const integral = varying.length === 1 && varying[0] !== undefined ? integrate(varying[0]) : partsOfProduct(context, integrate, varying);
  return constant === null ? integral : outside(integral, (inner) => algebra.multiply(constant, inner));
}

/** The factors of nested products, left to right. */
const factorsOf = (node: Expr): Expr[] => (node.kind === "arithmetic" && node.operator === "*" ? [...factorsOf(node.left), ...factorsOf(node.right)] : [node]);

/** ∫ of a product of factors in x by parts: one factor as f, the product of the rest as the polynomial p. */
function partsOfProduct(context: Context, integrate: Integrate, varying: Expr[]): Expr | null {
  const { algebra } = context;
  return varying.reduce<Expr | null>((found, f, index) => {
    if (found !== null) return found;
    const rest = varying.filter((_, other) => other !== index);
    const p = rest.slice(1).reduce((product, factor) => algebra.multiply(product, factor), rest[0] ?? algebra.number(1));
    return byParts(context, integrate, p, f);
  }, null);
}

/** ∫ a/b: a divisor free of x taken out, else c·∫b⁻¹ for a numerator free of x. */
function quotientRule(context: Context, integrate: Integrate, { left, right }: Arithmetic): Expr | null {
  const { algebra, mentions } = context;
  if (!mentions(right)) return outside(integrate(left), (integral) => algebra.divide(integral, right));
  if (mentions(left)) return null;
  return outside(integrate(algebra.power(right, algebra.number(-1))), (integral) => algebra.multiply(left, integral));
}

const outside = (integral: Expr | null, combine: (integral: Expr) => Expr): Expr | null => (integral === null ? null : combine(integral));

/** ∫ for a +, −, *, / or ^ node. */
function arithmeticRule(context: Context, integrate: Integrate, node: Arithmetic): Expr | null {
  const { algebra } = context;
  const both = (combine: (a: Expr, b: Expr) => Expr): Expr | null => {
    const [a, b] = [integrate(node.left), integrate(node.right)];
    return a === null || b === null ? null : combine(a, b);
  };
  switch (node.operator) {
    case "+":
      return both(algebra.add);
    case "-":
      return both(algebra.subtract);
    case "*":
      return productRule(context, integrate, node);
    case "/":
      return quotientRule(context, integrate, node);
    case "^":
      return powerRule(context, node.left, node.right);
  }
}

/** ∫ for a call: POWER as ^, the functions of one linear argument by their rule. */
function callIntegral(context: Context, node: Expr & { kind: "call" }): Expr | null {
  const [base, exponent] = node.args;
  const isPower = node.name.toUpperCase() === "POWER" && node.args.length === 2;
  return isPower && base !== undefined && exponent !== undefined ? powerRule(context, base, exponent) : callRule(context, node);
}

/** An antiderivative of `body` in the parameter `name`, or null when no rule applies. */
export function antiderivative(algebra: Algebra, body: Expr, name: string): Expr | null {
  const mentions = mentionsOf(name);
  const context: Context = { algebra, x: algebra.store.variable(name), name, mentions, read: ratioReader(mentions) };
  const { read } = context;
  const integrate: Integrate = (node) => {
    if (!context.mentions(node)) return algebra.multiply(node, context.x);
    const ratio = read(node);
    if (ratio !== null) return rationalIntegral(context, ratio);
    if (node.kind === "negate") return outside(integrate(node.operand), algebra.negate);
    if (node.kind === "call") return callIntegral(context, node);
    return node.kind === "arithmetic" ? arithmeticRule(context, integrate, node) : null;
  };
  return integrate(body);
}
