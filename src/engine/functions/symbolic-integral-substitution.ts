/**
 * INTEG.TEXT's substitution rule: ∫r(x)·f(g(x)) dx = k·F(g(x)) with F′ = f, for a polynomial g of degree 2 or more read
 * exactly and the rest of the product an exact polynomial r = k·g′ (t = g(x), substitution-math.ts). f is one of:
 * - EXP, SIN, COS, SINH and COSH (F from the cycling table), TAN, COT, SEC, CSC and TANH (symbolic-integral-tangent.ts),
 *   and SQRT, F(t) = (2/3)·t^(3/2);
 * - a constant power tᵉ, e not a whole number from 0, and c^t for a constant base c;
 * - over a divisor: 1/SQRT(t), F(t) = 2·SQRT(t), and 1/tᵉ, the divisor's base or the whole divisor as t (g alone being
 *   e = 1, F = LN|t|).
 * F is written over the body's own g; a SQRT or a power that is not whole the body divides by is kept as written, and a
 * whole one becomes g to a whole power, so F has a value wherever the body does, within the double range of its steps
 * and the SEC and CSC gaps of symbolic-integral-tangent.ts. Where none fits and `roots` is on, a polynomial times or over
 * the SQRT of a quadratic is tried (symbolic-integral-quadratic-root.ts). Pure: it only builds expressions with the writer it is given.
 */

import type { Fraction } from "./rational-math";
import { add, fraction, multiply, negate, ONE, subtract, type RationalPolynomial } from "./rational-polynomial-math";
import type { ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";
import { powerParts } from "./symbolic-float";
import { isTangentName, tangentAntiderivative } from "./symbolic-integral-tangent";
import {
  CYCLES,
  evaluatedRaise,
  exponentialOver,
  powerIntegral,
  scaled,
  threeHalvesPower,
  timesPower,
  TWO_THIRDS,
  written,
  type RaisedPower,
} from "./symbolic-integral-table";
import { isSubstitutedInner, substitutionScale } from "./substitution-math";
import { quadraticRootProduct, quadraticRootQuotient, type QuadraticRootProductTools } from "./symbolic-integral-quadratic-root";

const TWO = fraction(2n);

export interface SubstitutionTools extends QuadraticRootProductTools {
  /** Whether a polynomial times or over SQRT of a quadratic is tried where the substitution declines. */
  roots: boolean;
  /** Whether c^t has the antiderivative c^t/LN(c), c being a number other than 0 and 1 exactly and as evaluated. */
  isExponentialBase: (base: Expr) => boolean;
}

/** f(g) with the polynomial g, and k·F(g) written for a scale k. */
interface Composite {
  g: RationalPolynomial;
  antiderivative: (k: Fraction) => Expr | null;
}

/** A node in x read as an exact polynomial of degree 2 or more; else null. */
function innerPolynomial(tools: SubstitutionTools, node: Expr): RationalPolynomial | null {
  const g = tools.mentions(node) ? tools.polynomialOf(node) : null;
  return g !== null && isSubstitutedInner(g) ? g : null;
}

/** k·node, a minus sign of the node or of k written once in front. */
function signed(algebra: ExactWriter, k: Fraction, node: Expr): Expr | null {
  const [operand, scale] = node.kind === "negate" ? [node.operand, negate(k)] : [node, k];
  if (scale.numerator >= 0n) return scaled(algebra, scale, operand);
  const magnitude = scaled(algebra, negate(scale), operand);
  return magnitude === null ? null : algebra.negate(magnitude);
}

/** F(t) at t = inner for a call the table integrates in closed form, with its constant factor; else null. */
function callAntiderivative(algebra: ExactWriter, name: string, inner: Expr): [Fraction, Expr] | null {
  const [first] = CYCLES[name] ?? [];
  if (first !== undefined) return [fraction(BigInt(first[1])), algebra.call(first[0], inner)];
  if (isTangentName(name)) return [ONE, tangentAntiderivative(algebra, name, inner)];
  return name === "SQRT" ? [TWO_THIRDS, threeHalvesPower(algebra, inner)] : null;
}

/** f(g) as a factor of a product, f a call or a power the rule takes; else null. */
function compositeOf(tools: SubstitutionTools, node: Expr): Composite | null {
  const parts = powerParts(node);
  if (parts !== null) return powerComposite(tools, parts[0], parts[1]);
  const [inner] = node.kind === "call" && node.args.length === 1 ? node.args : [];
  const g = inner === undefined ? null : innerPolynomial(tools, inner);
  const name = node.kind === "call" ? node.name.toUpperCase() : "";
  const known = inner === undefined || g === null ? null : callAntiderivative(tools.algebra, name, inner);
  if (g === null || known === null) return null;
  const [factor, integral] = known;
  return { g, antiderivative: (k) => signed(tools.algebra, multiply(k, factor), integral) };
}

/** g^e for an exact constant e that is not a whole number from 0 (g^e would be a polynomial), or c^g; else null. */
function powerComposite(tools: SubstitutionTools, base: Expr, exponent: Expr): Composite | null {
  const { algebra } = tools;
  if (tools.mentions(exponent)) {
    const g = tools.isExponentialBase(base) ? innerPolynomial(tools, exponent) : null;
    const integral = exponentialOver(algebra, base, exponent);
    return g === null ? null : { g, antiderivative: (k) => signed(algebra, k, integral) };
  }
  const [g, e] = [innerPolynomial(tools, base), tools.exponentOf(exponent)];
  if (g === null || e === null || (e.denominator === 1n && e.numerator >= 0n)) return null;
  const power: RaisedPower = { base, raised: add(e, ONE), written: () => timesPower(algebra, base, exponent), evaluated: evaluatedRaise(exponent, 1) };
  return { g, antiderivative: (k) => powerIntegral(algebra, power, k) };
}

/** 1/divisor as f(g): SQRT(g); g^e for an exact constant e; and the divisor itself as g (e = 1), a power of g included. */
function reciprocalCompositesOf(tools: SubstitutionTools, divisor: Expr): Composite[] {
  const { algebra } = tools;
  const [root] = divisor.kind === "call" && divisor.name.toUpperCase() === "SQRT" && divisor.args.length === 1 ? divisor.args : [];
  const rootInner = root === undefined ? null : innerPolynomial(tools, root);
  if (root !== undefined) return rootInner === null ? [] : [{ g: rootInner, antiderivative: (k) => signed(algebra, multiply(k, TWO), divisor) }];
  const parts = powerParts(divisor);
  const whole = reciprocalPower(tools, divisor, null, divisor);
  const powered = parts === null ? null : reciprocalPower(tools, parts[0], parts[1], divisor);
  return [powered, whole].filter((composite): composite is Composite => composite !== null);
}

/** 1/divisor for the divisor base^exponent (base alone for no exponent) as t^−e at t = base; else null. */
function reciprocalPower(tools: SubstitutionTools, base: Expr, exponent: Expr | null, divisor: Expr): Composite | null {
  const { algebra } = tools;
  const e = exponent === null ? ONE : tools.mentions(exponent) ? null : tools.exponentOf(exponent);
  const g = innerPolynomial(tools, base);
  // A divisor g^e for a whole e from 0 down is an error where g is 0, which t^(1−e) would not be.
  if (g === null || e === null || (e.denominator === 1n && e.numerator <= 0n)) return null;
  const written = (): Expr => algebra.store.arithmetic("/", base, divisor);
  const power: RaisedPower = { base, raised: subtract(ONE, e), written, evaluated: evaluatedRaise(exponent, -1) };
  return { g, antiderivative: (k) => powerIntegral(algebra, power, k) };
}

/** k·F(g) where the polynomial r is k·g′; else null. */
function substituted({ g, antiderivative }: Composite, r: RationalPolynomial): Expr | null {
  const k = substitutionScale(r, g);
  return k === null || written(k) === null ? null : antiderivative(k);
}

/** ∫ of a product: the one factor f(g) among the factors, the rest an exact polynomial r = k·g′; else null. */
export function substitutionProduct(tools: SubstitutionTools, varying: Expr[]): Expr | null {
  const found = varying.flatMap((node, at) => {
    const composite = compositeOf(tools, node);
    return composite === null ? [] : [{ composite, at }];
  });
  const [only] = found;
  const r = found.length === 1 && only !== undefined ? tools.rest(varying, only.at) : null;
  return (r === null || only === undefined ? null : substituted(only.composite, r)) ?? (tools.roots ? quadraticRootProduct(tools, varying) : null);
}

/** ∫ numerator/divisor: an exact polynomial r = k·g′ over SQRT(g) or a constant power of g, the first reading that fits; else null. */
export function substitutionQuotient(tools: SubstitutionTools, numerator: Expr, divisor: Expr): Expr | null {
  const composites = reciprocalCompositesOf(tools, divisor);
  const r = composites.length === 0 ? null : tools.polynomialOf(numerator);
  const found = r === null ? null : composites.reduce<Expr | null>((found, composite) => found ?? substituted(composite, r), null);
  return found ?? (tools.roots ? quadraticRootQuotient(tools, numerator, divisor) : null);
}
