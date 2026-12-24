/**
 * INTEG.TEXT's antiderivatives in u of TAN, COT, SEC, CSC and TANH, written over the body's own u, so a linear u = a·x + b
 * is integrated as G(u)/a:
 * - ∫tan u = −ln|cos u| and ∫cot u = ln|sin u|;
 * - ∫csc u = ln|tan(u/2)| and ∫sec u = ln|tan(u/2 + π/4)|: the half-angle forms keep their digits near a pole, where
 *   ln|csc u + cot u| and ln|sec u + tan u| would subtract two numbers near 1/ε;
 * - ∫tanh u = ln cosh u, written |u| + ln((1 + (e^(−|u|))²)/2) so the text stays finite where COSH(u) would overflow.
 * - the squares: ∫tan² u = tan u − u, ∫sec² u = tan u, ∫csc² u = −cot u, ∫cot² u = −cot u − u, ∫tanh² u = u − tanh u
 *   (squareAntiderivative);
 * - a polynomial of degree at most 1 times sec², csc², sec·tan or csc·cot, by parts once (linearSecantParts);
 * - the whole powers from 3 up, by the reduction formulas (tangent-power-math.ts), written in powers of the body's call.
 * Pure: it only builds expressions with the writer it is given.
 */

import type { Fraction } from "./rational-math";
import { divide, fraction, isZero, multiply, negate, polyScale, ZERO, type RationalPolynomial } from "./rational-polynomial-math";
import { balancedSum, type ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";
import { fractionExpr, scaled } from "./symbolic-integral-table";
import { tangentPowerIntegral, type ReducedTerm } from "./tangent-power-math";

// A polynomial of degree at most 1 has at most two coefficients.
const LINEAR_LENGTH = 2;

export type TangentName = "TAN" | "COT" | "SEC" | "CSC" | "TANH";

const TANGENT_NAMES: readonly string[] = ["TAN", "COT", "SEC", "CSC", "TANH"];

export const isTangentName = (name: string): name is TangentName => TANGENT_NAMES.includes(name);

/**
 * ∫f(u)² du = sign·call(u) + uTerm·u, from tan² = sec² − 1, cot² = csc² − 1, tanh² = 1 − sech², (tan)′ = sec²,
 * (cot)′ = −csc² and (tanh)′ = sech².
 */
export interface SquareAntiderivative {
  readonly call: "TAN" | "COT" | "TANH";
  readonly sign: 1 | -1;
  /** The multiple of u in the antiderivative: the integral of the ±1 in the identity. */
  readonly uTerm: -1 | 0 | 1;
}

// A Map, so a name such as "constructor" finds nothing; frozen entries, so no caller can change a later answer.
const SQUARES: ReadonlyMap<string, SquareAntiderivative> = new Map([
  ["TAN", Object.freeze<SquareAntiderivative>({ call: "TAN", sign: 1, uTerm: -1 })],
  ["SEC", Object.freeze<SquareAntiderivative>({ call: "TAN", sign: 1, uTerm: 0 })],
  ["CSC", Object.freeze<SquareAntiderivative>({ call: "COT", sign: -1, uTerm: 0 })],
  ["COT", Object.freeze<SquareAntiderivative>({ call: "COT", sign: -1, uTerm: -1 })],
  ["TANH", Object.freeze<SquareAntiderivative>({ call: "TANH", sign: -1, uTerm: 1 })],
]);

/** The antiderivative of the square of TAN, SEC, CSC, COT or TANH; null for any other name. */
export const squareAntiderivative = (name: string): SquareAntiderivative | null => SQUARES.get(name) ?? null;

/** g(u) among SEC², CSC², SEC·TAN and CSC·COT, with ∫g(u) du = sign·integrated(u). */
export interface SecantProduct {
  readonly integrated: "TAN" | "COT" | "SEC" | "CSC";
  readonly sign: 1 | -1;
}

// Keyed by the factor names in alphabetical order, joined with "*".
const SECANT_PRODUCTS: ReadonlyMap<string, SecantProduct> = new Map([
  ["SEC*SEC", Object.freeze<SecantProduct>({ integrated: "TAN", sign: 1 })],
  ["CSC*CSC", Object.freeze<SecantProduct>({ integrated: "COT", sign: -1 })],
  ["SEC*TAN", Object.freeze<SecantProduct>({ integrated: "SEC", sign: 1 })],
  ["COT*CSC", Object.freeze<SecantProduct>({ integrated: "CSC", sign: -1 })],
]);

const PRODUCT_FACTORS = 2;

/** The product two factor names make (in either order, a square as its name twice); null for anything else. */
export const secantProduct = (names: readonly string[]): SecantProduct | null =>
  names.length === PRODUCT_FACTORS && names.every((name) => !name.includes("*")) ? (SECANT_PRODUCTS.get([...names].sort().join("*")) ?? null) : null;

export interface LinearSecantParts {
  /** W(x) = sign·p(x)/a, the factor of integrated(u). */
  wave: Fraction[];
  /** c = −sign·p′/a², the factor of the antiderivative of integrated(u) in u. */
  log: Fraction;
}

/**
 * ∫p(x)·g(u) dx = W(x)·F(u) + c·H(u) by parts, for g with ∫g du = sign·F(u), H with H′ = F, and p of degree at most 1
 * (a degree-2 p would leave ∫x·F(u), which is not elementary); null past degree 1 or for a zero slope.
 */
export function linearSecantParts(p: RationalPolynomial, slope: Fraction, sign: 1 | -1): LinearSecantParts | null {
  if (p.length > LINEAR_LENGTH || isZero(slope)) return null;
  const signed = fraction(BigInt(sign));
  const [, c1 = ZERO] = p;
  const wave = polyScale(p, divide(signed, slope));
  return { wave, log: negate(divide(multiply(signed, c1), multiply(slope, slope))) };
}

const HALF_ANGLE_DIVISOR = 2;
const QUARTER_TURN_DIVISOR = 4;
const DOUBLING = 2;

const logAbs = (algebra: ExactWriter, inner: Expr): Expr => algebra.call("LN", algebra.call("ABS", inner));

const halfAngle = (algebra: ExactWriter, u: Expr): Expr => algebra.divide(u, algebra.number(HALF_ANGLE_DIVISOR));

/** |u| + LN((1 + EXP(−|u|)²)/2), which is ln cosh u; squaring EXP(−|u|) keeps −2|u| from overflowing. */
function logCosh(algebra: ExactWriter, u: Expr): Expr {
  const size = algebra.call("ABS", u);
  const decay = algebra.power(algebra.call("EXP", algebra.negate(size)), algebra.number(DOUBLING));
  const mean = algebra.divide(algebra.add(algebra.number(1), decay), algebra.number(DOUBLING));
  return algebra.add(size, algebra.call("LN", mean));
}

/** G(u) whose derivative is the named function of u, over the body's u. */
export function tangentAntiderivative(algebra: ExactWriter, name: TangentName, u: Expr): Expr {
  if (name === "TAN") return algebra.negate(logAbs(algebra, algebra.call("COS", u)));
  if (name === "COT") return logAbs(algebra, algebra.call("SIN", u));
  if (name === "CSC") return logAbs(algebra, algebra.call("TAN", halfAngle(algebra, u)));
  if (name === "TANH") return logCosh(algebra, u);
  const quarterTurn = algebra.divide(algebra.call("PI"), algebra.number(QUARTER_TURN_DIVISOR));
  return logAbs(algebra, algebra.call("TAN", algebra.add(halfAngle(algebra, u), quarterTurn)));
}

// The powers past the square integrated by reduction; each step adds one term, so the text grows with the power.
export const MAX_TANGENT_POWER = 12;
const FIRST_REDUCED_POWER = 3;

const PARTNERS: Readonly<Partial<Record<TangentName, TangentName>>> = { SEC: "TAN", CSC: "COT" };

/** f(u)^power, times the partner call for SEC and CSC; the call alone at power 1, the partner alone at power 0. */
function reducedNode(algebra: ExactWriter, name: TangentName, u: Expr, power: number): Expr {
  const call = algebra.call(name, u);
  const powered = power === 1 ? call : algebra.power(call, algebra.number(power));
  const partner = PARTNERS[name];
  if (partner === undefined) return powered;
  return power === 0 ? algebra.call(partner, u) : algebra.multiply(powered, algebra.call(partner, u));
}

/** c·node with c an exact fraction; null past 10^15. */
function weighted(algebra: ExactWriter, c: Fraction, node: Expr): Expr | null {
  const coefficient = fractionExpr(algebra, c);
  return coefficient === null ? null : algebra.multiply(coefficient, node);
}

/** The reduction's terms in x for a slope a: each term's coefficient over a, x for ∫f⁰, and G(u)/a for ∫f¹. */
function reducedPieces(algebra: ExactWriter, name: TangentName, u: Expr, x: Expr, slope: Fraction, n: number): (Expr | null)[] | null {
  const integral = tangentPowerIntegral(name, n);
  if (integral === null) return null;
  const overSlope = (term: ReducedTerm): Expr | null => weighted(algebra, divide(term.coefficient, slope), reducedNode(algebra, name, u, term.power));
  const { rest } = integral;
  const last =
    rest === null
      ? []
      : [
          rest.order === 0
            ? weighted(algebra, rest.coefficient, x)
            : weighted(algebra, divide(rest.coefficient, slope), tangentAntiderivative(algebra, name, u)),
        ];
  return [...integral.terms.map(overSlope), ...last];
}

/** ∫f(u)ⁿ dx for f among TAN, COT, SEC, CSC and TANH, a linear u of slope a and 3 ≤ n ≤ MAX_TANGENT_POWER; else null. */
export function tangentPowerText(algebra: ExactWriter, name: TangentName, u: Expr, x: Expr, slope: Fraction, n: number): Expr | null {
  if (n < FIRST_REDUCED_POWER || n > MAX_TANGENT_POWER || isZero(slope)) return null;
  const pieces = reducedPieces(algebra, name, u, x, slope, n);
  const known = pieces?.filter((piece): piece is Expr => piece !== null) ?? [];
  return pieces !== null && known.length === pieces.length ? balancedSum(algebra, known) : null;
}

/** ∫f(u)² dx for a slope a: sign·call(u)/a, less x for TAN and COT, from x for TANH (squareAntiderivative); null past 10^15. */
export function tangentSquareText(algebra: ExactWriter, name: TangentName, u: Expr, x: Expr, slope: Fraction): Expr | null {
  const rule = squareAntiderivative(name);
  if (rule === null) return null;
  // x − c·call(u) for TANH, so the text does not read x + -c·call(u).
  if (rule.uTerm === 1) {
    const wave = scaled(algebra, divide(fraction(BigInt(-rule.sign)), slope), algebra.call(rule.call, u));
    return wave === null ? null : algebra.subtract(x, wave);
  }
  const wave = scaled(algebra, divide(fraction(BigInt(rule.sign)), slope), algebra.call(rule.call, u));
  return wave === null || rule.uTerm === 0 ? wave : algebra.subtract(wave, x);
}
