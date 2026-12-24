/**
 * INTEG.TEXT's rule table: an antiderivative of a LAMBDA body with respect to one parameter, built through
 * ExactWriter's non-folding constructors, or null when no rule applies (so the answer is #N/A, never a wrong one).
 * The rules, each a textbook one (Abramowitz & Stegun 3.3 for the table of integrals):
 * - a term free of x is c·x; linearity over +, −, negation and a factor or divisor free of x;
 * - a ratio of polynomials with exact coefficients (a polynomial among them) through APART's partial fractions:
 *   the polynomial part term by term, c/(a·x + b)ᵖ by the power rule, and (n₁x + n₀)/qᵐ for an irreducible
 *   quadratic q to a power of q, a LN and an ATAN (A&S 3.3.16), or for q with irrational real roots a second LN
 *   (A&S 3.3.17), with m > 1 brought down by the reduction formula derived at reciprocalQuadraticPower;
 * - powers of a linear u = a·x + b: uⁿ → uⁿ⁺¹/((n + 1)a), u⁻¹ → LN(ABS(u))/a; c^u → c^u/(a·LN c);
 * - EXP, SIN, COS, SINH, COSH and SQRT of a linear u, divided by a;
 * - a polynomial times EXP, SIN, COS, SINH or COSH of a linear u, by parts repeated:
 *   ∫p·g(u) = Σₖ (−1)ᵏ p⁽ᵏ⁾·Gₖ₊₁(u)/aᵏ⁺¹, Gⱼ the j-th antiderivative of g;
 * - LN, LOG, LOG10, ATAN, ATANH, ASIN, ACOS, ASINH and ACOSH of a linear u, alone or times a polynomial, by parts
 *   (symbolic-integral-inverse.ts);
 * - a polynomial times SQRT(u) or a non-whole power of a linear u, by t = u (symbolic-integral-root.ts);
 * - EXP, SINH or COSH of a linear u times SIN(v) or COS(v) for a linear v, alone or times a polynomial, by parts
 *   (symbolic-integral-waves.ts);
 * - whole powers and products of SIN and COS, or of SINH and COSH, of linear angles, by the product-to-sum formulas
 *   (trig-product-math.ts), alone or times a polynomial, then by parts.
 * - TAN, COT, SEC, CSC and TANH of a linear u, as G(u)/a, their squares, their whole powers from 3 by reduction, and a polynomial of
 *   degree 0 or 1 times SEC², CSC², SEC·TAN or CSC·COT of a linear u, by parts once (symbolic-integral-tangent.ts);
 * - f(g)·k·g′ for a polynomial g of degree 2 or more, as k·F(g), by the substitution t = g (symbolic-integral-substitution.ts),
 *   and else a polynomial times or over SQRT of a quadratic, as R·√q + λ·∫dx/√q (symbolic-integral-quadratic-root.ts).
 * Every number written is exact: u, n and p are read as exact fractions (the ratio reader; a constant written as
 * arithmetic only where the engine computes the same value, symbolic-float.ts), every coefficient
 * is worked in BigInt and written only while it fits 10^15, so neither rounding nor a hidden step (SIGN, a
 * comparison, IF) can pass for a straight line. The constant of integration is left out, as sympy leaves it. Pure.
 */

import { integratedPolynomial } from "./inverse-integral-math";
import { partialFractions, type PartialFraction } from "./partial-fraction-math";
import type { Fraction } from "./rational-math";
import {
  add,
  divide,
  fraction,
  isZero,
  multiply,
  negate,
  ONE,
  polyDerivative,
  polyDivide,
  polyGcd,
  polyScale,
  subtract,
  trim,
  ZERO,
  type RationalPolynomial,
} from "./rational-polynomial-math";
import { floatOf, keptWhole, powerParts } from "./symbolic-float";
import { hasConstantDivisor, ratioReading, type Ratio, type RatioReading } from "./symbolic-rational-reader";
import { splitsSum } from "./symbolic-ratio-restriction";
import { offerDeclined, ratioSlots, workedOnce, type RatioSlots } from "./symbolic-ratio-slots";
import { childrenOf, mentionsOf, type Expr } from "./symbolic-expression";
import { balancedSum, type ExactWriter } from "./symbolic-exact-writer";
import { inversePartsRule, type InverseTools, type PartsRule } from "./symbolic-integral-inverse";
import {
  isTangentName,
  linearSecantParts,
  secantProduct,
  tangentAntiderivative,
  tangentPowerText,
  tangentSquareText,
  type LinearSecantParts,
  type TangentName,
} from "./symbolic-integral-tangent";
import { appliedConstants, constantSteps, factorsOf, signedFactorsOf, writtenFactorCount, type ConstantStep } from "./symbolic-product-factors";
import { isZeroPart, isZeroWhereDefined, writtenProductSize } from "./symbolic-product-factors";
import { substitutionQuotient, substitutionProduct, type SubstitutionTools } from "./symbolic-integral-substitution";
import { rootPartsRule, type RootTools } from "./symbolic-integral-root";
import { nestedParts, type CyclingCall } from "./symbolic-integral-nested-parts";
import { binomialFractionText, binomialPowerRatioText, binomialPowerText, type BinomialTools } from "./symbolic-integral-binomial";
import { callName, growthWaveProduct, isTrigName, type WaveProductTools } from "./symbolic-integral-waves";
import {
  CYCLES,
  evaluatedRaise,
  exponentialOver,
  fractionExpr,
  powerIntegral,
  rootFraction,
  scaled,
  threeHalvesPower,
  timesPower,
  written,
} from "./symbolic-integral-table";
import { integratedTrigTerms, linearizedTrigProduct, type TrigFactor, type TrigTerm, type WaveName } from "./trig-product-math";
import { isCircularArgument } from "./trigonometry-math";

// Repeated integration by parts takes a polynomial factor of at most this degree.
const MAX_PARTS_DEGREE = 50;
// A product is rebuilt from this many factors as written at most, so its depth stays within the readers' reach.
const MAX_PRODUCT_FACTORS = 64;
// Partial fractions of a denominator past this degree take seconds and rarely split into linear and quadratic factors.
const MAX_FRACTION_DEGREE = 30;
// Partial fractions are worked for at most this many distinct ratios in one antiderivative, bounding its cost.
const MAX_FRACTION_RATIOS = 16;
const MINUS_ONE = fraction(-1n);

interface Context extends RatioReading {
  algebra: ExactWriter;
  x: Expr;
  mentions: (node: Expr) => boolean;
  fractions: RatioSlots<Expr>;
  // The fallback pass retries a ratio the earlier passes failed on; sharing their offers keeps one cap on distinct ratios.
  binomials: RatioSlots<Expr>;
  // The binomialPowers pass retries it once more, in slots of its own so fallback's misses do not answer for it.
  binomialPowers: RatioSlots<Expr>;
  // Off on the first pass, and without quadratic roots or nested by-parts sums on the second, so a body an earlier pass
  // integrates keeps its text, an outer retry's included.
  substitution: SubstitutionPass;
}

type SubstitutionPass = false | "composite" | "fallback" | "binomialPowers";
// binomialPowers is fallback plus Hermite's reduction, run only where every other pass failed, so no earlier answer changes.
const PASSES: readonly SubstitutionPass[] = [false, "composite", "fallback", "binomialPowers"];
const isLastResort = (pass: SubstitutionPass): boolean => pass === "fallback" || pass === "binomialPowers";

type Arithmetic = Expr & { kind: "arithmetic" };
type Polynomial = RationalPolynomial;
type Integrate = (node: Expr) => Expr | null;

/** A node free of x read as one exact fraction below 10^15 in numerator and denominator, else null. */
function exactConstant(context: Context, node: Expr): Fraction | null {
  const ratio = hasConstantDivisor(context.readUnrestricted, node) ? context.read(node) : null;
  const [top = fraction(0n)] = ratio?.top ?? [];
  const [bottom] = ratio?.bottom ?? [];
  if (ratio === null || bottom === undefined || ratio.top.length > 1 || ratio.bottom.length !== 1) return null;
  return written(divide(top, bottom));
}

/** An exponent read exactly, null where it is whole but the engine's is not. */
const exponentConstant = (context: Context, exponent: Expr): Fraction | null => keptWhole(exactConstant(context, exponent), floatOf(exponent));

/** A polynomial in x read with exact coefficients, else null. */
function exactPolynomial(context: Context, node: Expr): Polynomial | null {
  const ratio = hasConstantDivisor(context.readUnrestricted, node) ? context.read(node) : null;
  const [divisor] = ratio?.bottom ?? [];
  if (ratio === null || divisor === undefined || ratio.bottom.length !== 1) return null;
  const polynomial = polyScale(ratio.top, divide(ONE, divisor));
  return polynomial.every((c) => written(c) !== null) ? polynomial : null;
}

/** u as [b, a] when it reads as a polynomial of degree 1, u = a·x + b with exact coefficients; else null. */
function linearOf(context: Context, u: Expr): Polynomial | null {
  const polynomial = exactPolynomial(context, u);
  return polynomial?.length === 2 ? polynomial : null;
}

/** a in u = a·x + b, exactly, when u reads as a polynomial of degree 1; else null. */
const slopeOf = (context: Context, u: Expr): Fraction | null => linearOf(context, u)?.[1] ?? null;

/** xᵏ written plainly: 1, x, or x^k. */
function monomial(context: Context, k: number): Expr {
  if (k === 0) return context.algebra.number(1);
  return k === 1 ? context.x : context.algebra.power(context.x, context.algebra.number(k));
}

/** Σ cₖxᵏ as an expression, highest power first; null when a coefficient is past 10^15. */
function polynomialExpr(context: Context, p: Polynomial): Expr | null {
  const { algebra } = context;
  const terms = p.map((c, k) => ({ c, k })).filter(({ c }) => c.numerator !== 0n);
  return terms.toReversed().reduce<Expr | null>((sum, { c, k }) => {
    const coefficient = fractionExpr(algebra, c);
    if (sum === null || coefficient === null) return null;
    return algebra.add(sum, algebra.multiply(coefficient, monomial(context, k)));
  }, algebra.number(0));
}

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

/** ∫ 1/q with √|D| = r a fraction, in u = q′/r: (2/r)·ATAN(u) when D < 0, (1/r)·LN|(u − 1)/(u + 1)| when D > 0. */
function rationalRootQuadratic(context: Context, base: Polynomial, discriminant: Fraction, r: Fraction): Expr | null {
  const { algebra } = context;
  const u = polynomialExpr(context, polyScale(polyDerivative(base), divide(ONE, r)));
  const scale = fractionExpr(algebra, divide(fraction(2n), r));
  if (u === null || scale === null) return null;
  if (discriminant.numerator < 0n) return algebra.multiply(scale, algebra.call("ATAN", u));
  const one = algebra.number(1);
  return scaledLog(context, divide(ONE, r), algebra.divide(algebra.subtract(u, one), algebra.add(u, one)), true);
}

/** ∫ 1/q for q = c₂x² + c₁x + c₀ with discriminant D: an ATAN when D < 0, a LN of a ratio when D > 0. */
function reciprocalQuadratic(context: Context, base: Polynomial, discriminant: Fraction): Expr | null {
  const { algebra } = context;
  const exactRoot = rootFraction(magnitude(discriminant));
  if (exactRoot !== null) return rationalRootQuadratic(context, base, discriminant, exactRoot);
  const slope = polynomialExpr(context, polyDerivative(base));
  const inside = fractionExpr(algebra, magnitude(discriminant));
  if (slope === null || inside === null) return null;
  const root = algebra.call("SQRT", inside);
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

/** One partial fraction's antiderivative: past quadratic only a binomial base, to the power 1 on fallback or binomialPowers, higher on binomialPowers; else null. */
function partialFractionTerm(context: Context, term: PartialFraction): Expr | null {
  const degree = term.base.length - 1;
  if (degree === 0) return polynomialExpr(context, integratedPolynomial(polyScale(term.numerator, divide(ONE, term.base[0] ?? ONE))));
  if (degree === 1) return linearTerm(context, term);
  if (degree === 2) return quadraticTerm(context, term);
  const tools = binomialTools(context);
  if (term.power === 1) return isLastResort(context.substitution) ? binomialFractionText(tools, term.numerator, term.base) : null;
  return context.substitution === "binomialPowers" ? binomialPowerText(tools, term.numerator, term.base, term.power) : null;
}

const binomialTools = (context: Context): BinomialTools => ({ algebra: context.algebra, x: context.x, polynomial: (p) => polynomialExpr(context, p) });

/** ∫N/D for D, reduced, = a·xⁿ + b or a power of one within MAX_FRACTION_DEGREE, its polynomial part by the power rule; else null. */
function binomialRatio(context: Context, { top, bottom }: Ratio): Expr | null {
  if (bottom.length - 1 > MAX_FRACTION_DEGREE) return null;
  const { quotient, remainder } = polyDivide(top, bottom);
  const common = polyGcd(remainder, bottom);
  const [numerator, base] = [polyDivide(remainder, common).quotient, polyDivide(bottom, common).quotient];
  const tools = binomialTools(context);
  const rest =
    binomialFractionText(tools, numerator, base) ?? (context.substitution === "binomialPowers" ? binomialPowerRatioText(tools, numerator, base) : null);
  const polynomialPart = polynomialExpr(context, integratedPolynomial(quotient));
  return polynomialPart === null || rest === null ? null : context.algebra.add(polynomialPart, rest);
}

/** ∫ N/D for polynomials with exact numeric coefficients, through APART (a polynomial when D is a number). */
function partialFractionIntegral(context: Context, { top, bottom }: Ratio): Expr | null {
  if (bottom.length - 1 > MAX_FRACTION_DEGREE) return null;
  const terms = partialFractions(top, bottom);
  if (terms === null) return null;
  return terms.reduce<Expr | null>((sum, term) => {
    const integral = partialFractionTerm(context, term);
    return sum === null || integral === null ? null : context.algebra.add(sum, integral);
  }, context.algebra.number(0));
}

/** g(u) for g in CYCLES and a linear u, else null. */
function linearCall(context: Context, node: Expr): CyclingCall | null {
  if (node.kind !== "call" || node.args.length !== 1) return null;
  const cycle = CYCLES[node.name.toUpperCase()];
  const [u] = node.args;
  const slope = cycle === undefined || u === undefined ? null : slopeOf(context, u);
  return cycle === undefined || u === undefined || slope === null ? null : { cycle, u, slope };
}

const nonzeroDerivatives = (p: Polynomial): Polynomial[] => (p.length === 0 ? [] : [p, ...nonzeroDerivatives(polyDerivative(p))]);

/** ∫ p·g(u) by parts, expanded where its coefficients fit 10^15, else nested on fallback or binomialPowers (symbolic-integral-nested-parts.ts). */
function byParts(context: Context, p: Polynomial, line: CyclingCall): Expr | null {
  if (p.length - 1 > MAX_PARTS_DEGREE) return null;
  const nested = () => (isLastResort(context.substitution) ? nestedParts({ algebra: context.algebra, monomial: (k) => monomial(context, k) }, p, line) : null);
  return expandedParts(context, p, line) ?? nested();
}

/** ∫ p·g(u) = Σₖ (−1)ᵏ p⁽ᵏ⁾·Gₖ₊₁(u)/aᵏ⁺¹, each coefficient worked exactly (p = 1 for g(u) alone). */
function expandedParts(context: Context, p: Polynomial, { cycle, u, slope }: CyclingCall): Expr | null {
  const { algebra } = context;
  const inverseSlope = divide(ONE, slope);
  return nonzeroDerivatives(p).reduce<{ sum: Expr | null; factor: Fraction }>(
    ({ sum, factor }, pk, k) => {
      const [name, sign] = cycle[k % cycle.length] ?? ["EXP", 1];
      const next = multiply(factor, inverseSlope);
      const coefficients = polynomialExpr(context, polyScale(pk, multiply(next, fraction(BigInt(sign)))));
      const term = coefficients === null ? null : algebra.multiply(coefficients, algebra.call(name, u));
      return { sum: sum === null || term === null ? null : algebra.add(sum, term), factor: multiply(next, MINUS_ONE) };
    },
    { sum: algebra.number(0), factor: ONE },
  ).sum;
}

/** ∫ SQRT(u) = (2/(3a))·u^(3/2) for a linear u. */
function rootRule(context: Context, u: Expr): Expr | null {
  const slope = slopeOf(context, u);
  return slope === null ? null : scaled(context.algebra, divide(fraction(2n), multiply(fraction(3n), slope)), threeHalvesPower(context.algebra, u));
}

/** ∫ TAN, COT, SEC, CSC or TANH of a linear u: G(u)/a (symbolic-integral-tangent.ts). */
function tangentRule(context: Context, name: TangentName, u: Expr): Expr | null {
  const slope = slopeOf(context, u);
  return slope === null ? null : scaled(context.algebra, divide(ONE, slope), tangentAntiderivative(context.algebra, name, u));
}

const SQUARE = fraction(2n);

/**
 * ∫ TAN, COT, SEC, CSC or TANH of a linear u to a whole power: the square from its identity, the powers from 3 by
 * reduction (symbolic-integral-tangent.ts); else null.
 */
function tangentPowerRule(context: Context, base: Expr, exponent: Expr): Expr | null {
  const n = exponentConstant(context, exponent);
  const name = base.kind === "call" && base.args.length === 1 ? base.name.toUpperCase() : "";
  const [u] = base.kind === "call" ? base.args : [];
  const slope = u === undefined || !isTangentName(name) || n === null || n.denominator !== 1n ? null : slopeOf(context, u);
  if (u === undefined || !isTangentName(name) || n === null || slope === null) return null;
  const power = Number(n.numerator);
  if (power === 2) return tangentSquareText(context.algebra, name, u, context.x, slope);
  return tangentPowerText(context.algebra, name, u, context.x, slope, power);
}

interface SecantFactor {
  names: string[];
  u: Expr;
  line: Polynomial;
}

/** SEC, CSC, TAN or COT of a linear u, or SEC or CSC of one squared, as its names and u; else null. */
function secantFactorOf(context: Context, node: Expr): SecantFactor | null {
  const [base, exponent] = powerParts(node) ?? [node, null];
  const n = exponent === null ? ONE : exponentConstant(context, exponent);
  const name = base.kind === "call" && base.args.length === 1 ? base.name.toUpperCase() : "";
  const [u] = base.kind === "call" ? base.args : [];
  const line = u === undefined ? null : exactPolynomial(context, u);
  const squared = n !== null && isZero(subtract(n, SQUARE));
  if (u === undefined || line?.length !== 2 || n === null || !SECANT_NAMES.includes(name)) return null;
  if (!squared && !isZero(subtract(n, ONE))) return null;
  return { names: squared ? [name, name] : [name], u, line };
}

const SECANT_NAMES: readonly string[] = ["SEC", "CSC", "TAN", "COT"];

/** p·SEC², p·CSC², p·SEC·TAN or p·CSC·COT of one linear u, p of degree at most 1, by parts once; else null. */
function secantPartsRule(context: Context, varying: Expr[]): Expr | null {
  const read = varying.map((node) => secantFactorOf(context, node));
  const factors = read.filter((factor): factor is SecantFactor => factor !== null);
  const [first] = factors;
  const product = secantProduct(factors.flatMap(({ names }) => names));
  // One argument node (the store interns nodes): x/10 and 0.1*x are equal exactly but can round to opposite sides of a pole.
  if (first === undefined || product === null || !factors.every(({ u }) => u === first.u)) return null;
  const p = polynomialRest(context, varying, (k) => read[k] !== null);
  const [, slope = ZERO] = first.line;
  const parts = p === null ? null : linearSecantParts(p, slope, product.sign);
  return parts === null ? null : secantPartsText(context, parts, product.integrated, first.u);
}

/** W(x)·F(u) + c·H(u), H the antiderivative of F in u; null past 10^15. */
function secantPartsText(context: Context, { wave, log }: LinearSecantParts, integrated: TangentName, u: Expr): Expr | null {
  const { algebra } = context;
  const call = algebra.call(integrated, u);
  const [constant] = wave;
  const written = wave.length === 1 && constant !== undefined ? scaled(context.algebra, constant, call) : multipliedBy(context, wave, call);
  if (written === null || isZero(log)) return written;
  const antiderivative = tangentAntiderivative(algebra, integrated, u);
  // Fold the sign of −LN(…) and of c into one + or −, so the text never reads + -c*-LN(…).
  const [logCall, factor] = antiderivative.kind === "negate" ? [antiderivative.operand, negate(log)] : [antiderivative, log];
  const logTerm = scaled(context.algebra, magnitude(factor), logCall);
  if (logTerm === null) return null;
  return factor.numerator < 0n ? algebra.subtract(written, logTerm) : algebra.add(written, logTerm);
}

const multipliedBy = (context: Context, p: Polynomial, call: Expr): Expr | null => {
  const factor = polynomialExpr(context, p);
  return factor === null ? null : context.algebra.multiply(factor, call);
};

/** ∫ for a call: POWER as ^, SQRT, TAN and its kin, and the cycling functions of a linear u. */
function callRule(context: Context, node: Expr & { kind: "call" }): Expr | null {
  const name = node.name.toUpperCase();
  const [first, second] = node.args;
  if (name === "POWER" && node.args.length === 2 && first !== undefined && second !== undefined) return powerRule(context, first, second);
  if (name === "SQRT" && node.args.length === 1 && first !== undefined) return rootRule(context, first) ?? substitutedProduct(context, [node]);
  if (isTangentName(name) && node.args.length === 1 && first !== undefined) return tangentRule(context, name, first);
  const rule = partsRuleOf(context, node);
  return rule === null ? null : rule([ONE]);
}

/** ∫ of the factors by substitution, on the pass that tries it; else null. */
const substitutedProduct = (context: Context, varying: Expr[]): Expr | null =>
  context.substitution ? substitutionProduct(substitutionTools(context), varying) : null;

/** The tools the substitution rule works with, over this antiderivative's x. */
function substitutionTools(context: Context): SubstitutionTools {
  return {
    algebra: context.algebra,
    polynomial: (p) => polynomialExpr(context, p),
    roots: isLastResort(context.substitution),
    mentions: context.mentions,
    polynomialOf: (node) => exactPolynomial(context, node),
    exponentOf: (node) => exponentConstant(context, node),
    isExponentialBase: (base) => isExponentialBase(context, base),
    rest: (varying, taken) => {
      const others = varying.filter((_, k) => k !== taken);
      const rest = productOf(context.algebra, others);
      return rest === null ? null : exactPolynomial(context, rest);
    },
  };
}

/** The tools the inverse-function and root rules work with, over this antiderivative's x. */
function inverseTools(context: Context): InverseTools & RootTools {
  return {
    algebra: context.algebra,
    mentions: context.mentions,
    linearOf: (u) => linearOf(context, u),
    polynomial: (p) => polynomialExpr(context, p),
    constantOf: (node) => (context.mentions(node) ? null : exactConstant(context, node)),
    valueOf: (node) => (context.mentions(node) ? null : floatOf(node)),
  };
}

/** ∫p·g(u) for g(u) a cycling function, an inverse function or a non-whole power of a linear u, as a rule over p; else null. */
function partsRuleOf(context: Context, node: Expr): PartsRule | null {
  const call = linearCall(context, node);
  if (call !== null) return (p) => byParts(context, p, call);
  const tools = inverseTools(context);
  const inverse = inversePartsRule(tools, node) ?? rootPartsRule(tools, node);
  return inverse === null ? null : (p) => (p.length - 1 > MAX_PARTS_DEGREE ? null : inverse(p));
}

/**
 * ∫ u^e for a linear u and an exact constant n = e: LN(ABS(u))/a at n = −1, uⁿ⁺¹/((n + 1)a) for a whole n, and
 * u·u^e/((n + 1)a) otherwise, keeping e as written so an odd root of a negative u has the value the engine gives u^e.
 */
function powerOfLinear(context: Context, base: Expr, exponent: Expr, n: Fraction): Expr | null {
  const slope = slopeOf(context, base);
  return slope === null
    ? null
    : powerIntegral(
        context.algebra,
        { base, raised: add(n, ONE), written: () => timesPower(context.algebra, base, exponent), evaluated: evaluatedRaise(exponent, 1) },
        divide(ONE, slope),
      );
}

/**
 * A base whose c^u has an antiderivative c^u/(a·LN c): a number above 0 and not 1 both exactly and as the engine
 * evaluates it (so LN c is no 0). A parameter or reference is no base: where it is 0 or 1 the text would fail where the body does not.
 */
function isExponentialBase(context: Context, base: Expr): boolean {
  if (context.mentions(base)) return false;
  const exact = exactConstant(context, base);
  const evaluated = floatOf(base);
  return exact !== null && exact.numerator > 0n && exact.numerator !== exact.denominator && evaluated !== null && evaluated > 0 && evaluated !== 1;
}

/** ∫ c^u for a linear u: c^u/(a·LN c). */
function exponentialOfLinear(context: Context, base: Expr, exponent: Expr): Expr | null {
  const slope = isExponentialBase(context, base) ? slopeOf(context, exponent) : null;
  return slope === null ? null : scaled(context.algebra, divide(ONE, slope), exponentialOver(context.algebra, base, exponent));
}

/** ∫ base^exponent: an exact constant exponent, or an exponent in x over a constant base. */
function powerRule(context: Context, base: Expr, exponent: Expr): Expr | null {
  const n = exponentConstant(context, exponent);
  // u⁰ is an error where u is 0 (0⁰ is #NUM!), which ∫ = u/a would not be.
  if (n !== null) return n.numerator === 0n ? null : powerOfLinear(context, base, exponent, n);
  return context.mentions(exponent) ? exponentialOfLinear(context, base, exponent) : null;
}

const productOf = (algebra: ExactWriter, factors: Expr[]): Expr | null =>
  factors.reduce<Expr | null>((product, factor) => (product === null ? factor : algebra.multiply(product, factor)), null);

const isWaveName = (name: string | null): name is WaveName => isTrigName(name) || name === "SINH" || name === "COSH";

/** The factors not taken, multiplied, as an exact nonzero polynomial ([1] when none are left); else null. */
function polynomialRest(context: Context, varying: Expr[], taken: (k: number) => boolean): Polynomial | null {
  const rest = productOf(
    context.algebra,
    varying.filter((_, k) => !taken(k)),
  );
  if (rest === null) return [ONE];
  const p = exactPolynomial(context, rest);
  return p === null || p.length === 0 || p.length - 1 > MAX_PARTS_DEGREE ? null : p;
}

/** The tools the EXP, SINH or COSH times SIN or COS rule works with, over this antiderivative's x. */
function waveTools(context: Context): WaveProductTools {
  return {
    algebra: context.algebra,
    polynomial: (p) => polynomialExpr(context, p),
    slopeOf: (u) => slopeOf(context, u),
    rest: (varying, taken) => polynomialRest(context, varying, taken),
  };
}

/** SIN(u), COS(u), SINH(u) or COSH(u) of a linear u, to a whole constant power or alone, as a factor; else null. */
function trigFactorOf(context: Context, node: Expr): TrigFactor | null {
  const [base, exponent] = powerParts(node) ?? [node, null];
  const power = exponent === null ? ONE : exponentConstant(context, exponent);
  const kind = callName(base);
  const [u] = base.kind === "call" && base.args.length === 1 ? base.args : [];
  const line = u === undefined ? null : exactPolynomial(context, u);
  if (!isWaveName(kind) || power === null || power.denominator !== 1n || line?.length !== 2) return null;
  const [intercept = ZERO, slope = ZERO] = line;
  return { kind, slope, intercept, power: Number(power.numerator) };
}

const fractionValue = (q: Fraction): number => Number(q.numerator) / Number(q.denominator);

const HYPERBOLIC: Readonly<Partial<Record<WaveName, (angle: number) => number>>> = { SINH: Math.sinh, COSH: Math.cosh };

/** Whether kind(angle) of a constant angle has a value: SIN and COS below the circular limit, SINH and COSH where finite. */
function constantWaveDefined(kind: WaveName, angle: Fraction): boolean {
  const hyperbolic = HYPERBOLIC[kind];
  const value = fractionValue(angle);
  return hyperbolic === undefined ? isCircularArgument(value) : Number.isFinite(hyperbolic(value));
}

/**
 * c·kind(slope·x + intercept), or c·kind(intercept)·x for a term without slope (c·x for COS(0) and COSH(0)); null past
 * 10^15, or for a constant angle where kind has no value, as the text would be #NUM! at every x.
 */
function trigTermExpr(context: Context, term: TrigTerm, timesX: boolean): Expr | null {
  const { algebra } = context;
  const coefficient = fractionExpr(algebra, term.coefficient);
  if (timesX && isZero(term.intercept)) return coefficient === null ? null : algebra.multiply(coefficient, context.x);
  if (timesX && !constantWaveDefined(term.kind, term.intercept)) return null;
  const angle = polynomialExpr(context, trim([term.intercept, term.slope]));
  if (coefficient === null || angle === null) return null;
  const wave = algebra.multiply(coefficient, algebra.call(term.kind, angle));
  return timesX ? algebra.multiply(wave, context.x) : wave;
}

/** ∫ Σ terms without a polynomial factor: each term integrated in closed form. */
function trigSumIntegral(context: Context, terms: TrigTerm[]): Expr | null {
  const { terms: waves, linear } = integratedTrigTerms(terms);
  const pieces = [...linear.map((term) => trigTermExpr(context, term, true)), ...waves.map((term) => trigTermExpr(context, term, false))];
  const known = pieces.filter((piece): piece is Expr => piece !== null);
  return known.length === pieces.length ? balancedSum(context.algebra, known) : null;
}

/** ∫p·c·kind(αx + β): by parts for α ≠ 0, else c·kind(β)·P(x) with P = ∫p (c·P(x) for COS(0)). */
function polynomialTrigTerm(context: Context, p: Polynomial, term: TrigTerm): Expr | null {
  const scaled = polyScale(p, term.coefficient);
  const cycle = CYCLES[term.kind];
  const angle = polynomialExpr(context, trim([term.intercept, term.slope]));
  if (!isZero(term.slope)) return cycle === undefined || angle === null ? null : byParts(context, scaled, { cycle, u: angle, slope: term.slope });
  const integral = polynomialExpr(context, integratedPolynomial(scaled));
  if (integral === null || isZero(term.intercept)) return integral;
  return angle === null || !constantWaveDefined(term.kind, term.intercept) ? null : context.algebra.multiply(context.algebra.call(term.kind, angle), integral);
}

/** ∫p·Σ terms for a polynomial p: term by term, stopping at the first term without an answer. */
function polynomialTrigSum(context: Context, p: Polynomial, terms: TrigTerm[]): Expr | null {
  const pieces: Expr[] = [];
  const complete = terms.every((term) => {
    const piece = polynomialTrigTerm(context, p, term);
    if (piece !== null) pieces.push(piece);
    return piece !== null;
  });
  return complete ? balancedSum(context.algebra, pieces) : null;
}

/**
 * ∫ of a product of powers of SIN and COS, or of SINH and COSH, of linear angles, through its product-to-sum expansion,
 * alone or times an exact polynomial; a polynomial times a single bare call is left to the parts rule, whose text it
 * keeps (one written to the power 1 is expanded, as the parts rule does not read it); else null.
 */
function trigProduct(context: Context, varying: Expr[]): Expr | null {
  const read = varying.map((node) => trigFactorOf(context, node));
  const factors = read.filter((factor): factor is TrigFactor => factor !== null);
  const degree = factors.reduce((sum, { power }) => sum + power, 0);
  const p = polynomialRest(context, varying, (k) => read[k] !== null);
  const alone = factors.length === varying.length;
  const bare = varying.every((node, k) => read[k] === null || powerParts(node) === null);
  const terms = factors.length === 0 || p === null || (!alone && degree < 2 && bare) ? null : linearizedTrigProduct(factors);
  if (terms === null || p === null) return null;
  return alone ? trigSumIntegral(context, terms) : polynomialTrigSum(context, p, terms);
}

/** ∫ of a product that reads as a ratio: by partial fractions where the reading keeps the body's errors, else by substitution. */
function ratioProduct(context: Context, whole: Expr, varying: Expr[]): Expr | null {
  return readRatioIntegral(context, whole) ?? substitutedProduct(context, varying);
}

/**
 * ∫ of a product of factors in x: as a ratio of polynomials, EXP times SIN or COS, powers and products of SIN and COS
 * or of SINH and COSH, else one factor g(u) and the rest an exact polynomial.
 */
function varyingProduct(context: Context, integrate: Integrate, varying: Expr[]): Expr | null {
  const whole = productOf(context.algebra, varying);
  if (varying.length === 1 && whole !== null) return integrate(whole);
  const ratio = whole === null ? null : context.readUnrestricted(whole);
  if (whole !== null && ratio !== null) return isZeroWhereDefined(whole, ratio) ? null : ratioProduct(context, whole, varying);
  const pair =
    growthWaveProduct(waveTools(context), varying) ??
    trigProduct(context, varying) ??
    secantPartsRule(context, varying) ??
    substitutedProduct(context, varying);
  if (pair !== null) return pair;
  const rules = varying.map((factor) => partsRuleOf(context, factor));
  const index = rules.findIndex((rule) => rule !== null);
  const rule = rules[index];
  // With two g(u) factors the rest is no polynomial, so only a lone one is tried, and the rest is built once.
  if (rule === undefined || rule === null || rules.some((other, k) => k !== index && other !== null)) return null;
  const rest = productOf(
    context.algebra,
    varying.filter((_, k) => k !== index),
  );
  const p = rest === null ? null : exactPolynomial(context, rest);
  return p === null ? null : rule(p);
}

/**
 * ∫ a·b. A side free of x stays where the body has it, ∫a·c as (∫a)·c; with x on both sides, the factors with x are
 * integrated together and each factor free of x is applied to that as constantSteps orders them, a choice that can
 * still leave the double range where the body does not; else (an exact coefficient past its limit on the way) all the factors are
 * integrated together. A side free of x whose in-place form fails goes the same way, and last a unary minus among the
 * factors is taken out as one sign.
 */
function productRule(context: Context, integrate: Integrate, node: Arithmetic): Expr | null {
  const { algebra, mentions } = context;
  const timesRight = mentions(node.right) ? null : outside(integrate(node.left), (integral) => algebra.multiplyFactor(node.right, integral, "right"));
  const timesLeft =
    timesRight !== null || mentions(node.left) ? null : outside(integrate(node.right), (integral) => algebra.multiplyFactor(node.left, integral, "left"));
  return (
    timesRight ??
    timesLeft ??
    factorProduct(context, integrate, factorsOf(mentions, node), constantSteps(mentions, node, false)) ??
    signedProduct(context, integrate, node)
  );
}

/** ∫ of the product with its unary minuses taken out, negated when they are odd in number; null when there are none. */
function signedProduct(context: Context, integrate: Integrate, node: Arithmetic): Expr | null {
  const { factors, signed, negated } = signedFactorsOf(context.mentions, node);
  if (!signed) return null;
  const integral = factorProduct(context, integrate, factors, constantSteps(context.mentions, node, true));
  return negated ? outside(integral, context.algebra.negate) : integral;
}

/** The rest integrated together with the factors free of x applied in `steps`; else all of them integrated together. */
function factorProduct(context: Context, integrate: Integrate, factors: Expr[], steps: readonly ConstantStep[]): Expr | null {
  const { algebra, mentions } = context;
  if (writtenFactorCount(mentions, factors) > MAX_PRODUCT_FACTORS) return null;
  const integral = varyingProduct(context, integrate, factors.filter(mentions));
  if (steps.length === 0) return integral;
  return outside(integral, (inner) => appliedConstants(steps, inner, algebra.multiplyFactor)) ?? varyingProduct(context, integrate, factors);
}

/** ∫ a/b: (∫a)/b for a divisor free of x, else c·∫b⁻¹ for a numerator free of x. */
function quotientRule(context: Context, integrate: Integrate, { left, right }: Arithmetic): Expr | null {
  const { algebra, mentions } = context;
  if (!mentions(right)) return outside(integrate(left), (integral) => algebra.divideByFactor(integral, right));
  if (mentions(left)) return context.substitution ? substitutionQuotient(substitutionTools(context), left, right) : null;
  return outside(integrate(algebra.power(right, algebra.number(-1))), (integral) => algebra.multiplyFactor(left, integral, "left"));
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

/** ∫ of a node read as a ratio; one whose reading is declined is not integrated but still takes its slot. */
function readRatioIntegral(context: Context, node: Expr): Expr | null {
  const ratio = context.read(node);
  if (ratio !== null) return rationalIntegral(context, ratio);
  const exact = context.readUnrestricted(node);
  if (exact !== null) offerDeclined(context.fractions, exact);
  return null;
}

/** ∫ N/D by partial fractions, within the antiderivative's MAX_FRACTION_RATIOS slots. */
const rationalIntegral = (context: Context, ratio: Ratio): Expr | null =>
  workedOnce(context.fractions, ratio, MAX_FRACTION_RATIOS, () => partialFractionIntegral(context, ratio)) ??
  (isLastResort(context.substitution)
    ? workedOnce(lastResortSlots(context), ratio, MAX_FRACTION_RATIOS, () => partialFractionIntegral(context, ratio) ?? binomialRatio(context, ratio))
    : null);

const lastResortSlots = (context: Context): RatioSlots<Expr> => (context.substitution === "binomialPowers" ? context.binomialPowers : context.binomials);

/** A number written that is no finite number (1E309), which no text could write back. */
const hasNonFinite = (node: Expr): boolean => (node.kind === "number" ? !Number.isFinite(node.value) : childrenOf(node).some(hasNonFinite));

// Nodes are interned, so a subtree the product rule's fallbacks reach again is integrated once, not once per path.
function memoised(integrateOnce: Integrate, integrated: Map<Expr, Expr | null>): Integrate {
  return (node) => {
    const known = integrated.get(node);
    if (known !== undefined) return known;
    const answer = integrateOnce(node);
    integrated.set(node, answer);
    return answer;
  };
}

/** An antiderivative of `body` in the parameter `name`, or null when no rule applies; a power of a linear term is integrated as one, not expanded, so its values do not cancel. */
export function antiderivative(algebra: ExactWriter, body: Expr, name: string): Expr | null {
  if (hasNonFinite(body)) return null;
  const mentions = mentionsOf(name);
  const fractions = ratioSlots<Expr>();
  const shared = {
    algebra,
    x: algebra.store.variable(name),
    mentions,
    ...ratioReading(mentions, MAX_FRACTION_DEGREE),
    fractions,
    binomials: { ...ratioSlots<Expr>(), offered: fractions.offered },
    binomialPowers: { ...ratioSlots<Expr>(), offered: fractions.offered },
  };
  // A part an earlier pass integrated keeps that text inside the whole a later pass takes, as it would alone.
  const known = new Map<Expr, Expr | null>();
  return PASSES.reduce<Expr | null>((found, substitution) => {
    if (found !== null) return found;
    [...known].forEach(([node, text]) => text === null && known.delete(node));
    return integratePass({ ...shared, substitution }, body, known);
  }, null);
}
/** ∫ body on one pass of the rules, each node integrated once on it and recorded in `integrated`. */
function integratePass(context: Context, body: Expr, integrated: Map<Expr, Expr | null>): Expr | null {
  const { algebra, mentions } = context;
  const integrateOnce: Integrate = (node) => {
    if (!mentions(node)) return algebra.multiplyFactor(node, context.x, "left");
    if (context.disagrees(node)) return null;
    // F = 0 would drop the points where such a part is an error, so it is its own antiderivative, as written; elsewhere
    // a zero ratio not written as a polynomial is declined rather than integrated as a ratio to 0.
    if (isZeroPart({ ...context, read: context.readUnrestricted }, node, MAX_PRODUCT_FACTORS))
      return writtenProductSize(node) <= MAX_PRODUCT_FACTORS ? node : null;
    const parts = powerParts(node);
    const direct = parts === null ? null : (powerRule(context, parts[0], parts[1]) ?? substitutedProduct(context, [node]));
    if (direct !== null) return direct;
    const trigPower = parts === null ? null : (trigProduct(context, [node]) ?? tangentPowerRule(context, parts[0], parts[1]));
    if (trigPower !== null) return trigPower;
    const rational = readRatioIntegral(context, node);
    if (rational !== null) return rational;
    if (!splitsSum(context, node)) return null;
    if (node.kind === "negate") return outside(integrate(node.operand), algebra.negate);
    if (node.kind === "call") return callRule(context, node);
    return node.kind === "arithmetic" ? arithmeticRule(context, integrate, node) : null;
  };
  const integrate = memoised(integrateOnce, integrated);
  return integrate(body);
}
