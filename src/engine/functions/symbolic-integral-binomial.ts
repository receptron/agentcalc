/**
 * INTEG.TEXT's text for ∫p/(a·xⁿ + b), n ≥ 3, from binomial-fraction-math.ts: R written `(|b/a|)^(1/n)`, t = x/R, each
 * root pair's ln qₖ and atan((t − cos θₖ)/sin θₖ) with θₖ = πk/n written `k/n*PI()`, and the real roots through
 * LN(ABS(a·xⁿ + b)). Every number written is an exact fraction below 10^15, or null. Pure: it only builds expressions
 * with the writer it is given.
 */

import { binomialIntegral, type BinomialIntegral, type RadicalTerm } from "./binomial-fraction-math";
import { hermiteReduction, type RationalTerm } from "./hermite-reduction-math";
import type { Fraction } from "./rational-math";
import {
  divide,
  fraction,
  isZero,
  leading,
  ONE,
  polyDerivative,
  polyDivide,
  polyGcd,
  polyPower,
  polyScale,
  polySubtract,
  type RationalPolynomial,
} from "./rational-polynomial-math";
import { balancedSum, type ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";
import { fractionExpr } from "./symbolic-integral-table";

export interface BinomialTools {
  algebra: ExactWriter;
  x: Expr;
  polynomial: (p: RationalPolynomial) => Expr | null;
}

interface Written {
  tools: BinomialTools;
  integral: BinomialIntegral;
}

const isOne = (q: Fraction): boolean => q.numerator === q.denominator;

/** R^e for e = power/n, 1 for e = 0 or R = 1; null past 10^15. */
function rootPowerExpr({ tools, integral }: Written, power: number): Expr | null {
  if (power === 0 || isOne(integral.radicand)) return tools.algebra.number(1);
  const base = fractionExpr(tools.algebra, integral.radicand);
  const exponent = fractionExpr(tools.algebra, fraction(BigInt(power), BigInt(integral.n)));
  return base === null || exponent === null ? null : tools.algebra.power(base, exponent);
}

/** COS or SIN of πm/n, written `m/n*PI()`. */
function waveExpr({ tools, integral }: Written, wave: "COS" | "SIN", turn: number): Expr | null {
  const angle = fractionExpr(tools.algebra, fraction(BigInt(turn), BigInt(integral.n)));
  return angle === null ? null : tools.algebra.call(wave, tools.algebra.multiply(angle, tools.algebra.call("PI")));
}

/** Σ coefficient·R^e·wave as one expression; null past 10^15. */
function radicalSum(written: Written, terms: readonly RadicalTerm[]): Expr | null {
  const { algebra } = written.tools;
  const parts = terms.map((term) => {
    const coefficient = fractionExpr(algebra, term.coefficient);
    const root = rootPowerExpr(written, term.rootPower);
    const wave = term.wave === "ONE" ? algebra.number(1) : waveExpr(written, term.wave, term.turn);
    return coefficient === null || root === null || wave === null ? null : algebra.multiply(algebra.multiply(coefficient, root), wave);
  });
  const known = parts.filter((part): part is Expr => part !== null);
  return known.length === parts.length ? balancedSum(algebra, known) : null;
}

/** factor·call, nothing where the factor has no terms; null past 10^15. */
function weighted(written: Written, terms: readonly RadicalTerm[], call: () => Expr | null): Expr[] | null {
  if (terms.length === 0) return [];
  const [factor, value] = [radicalSum(written, terms), call()];
  return factor === null || value === null ? null : [written.tools.algebra.multiply(factor, value)];
}

/** t = x/R. */
const scaledX = (written: Written): Expr | null => {
  const root = rootPowerExpr(written, 1);
  return root === null ? null : written.tools.algebra.divide(written.tools.x, root);
};

/** (t − cos θ, sin θ) for θ = πk/n, exactly (t, 1) at θ = π/2. */
function shifted(written: Written, turn: number): [Expr, Expr] | null {
  const { algebra } = written.tools;
  const t = scaledX(written);
  if (t === null || 2 * turn === written.integral.n) return t === null ? null : [t, algebra.number(1)];
  const [cosine, sine] = [waveExpr(written, "COS", turn), waveExpr(written, "SIN", turn)];
  return cosine === null || sine === null ? null : [algebra.subtract(t, cosine), sine];
}

/** Aₖ·LN(qₖ) and the ATAN term of one root pair. */
function pairTerms(written: Written, pair: BinomialIntegral["pairs"][number]): Expr[] | null {
  const { algebra } = written.tools;
  const parts = shifted(written, pair.turn);
  if (parts === null) return null;
  const [offset, height] = parts;
  const square = (node: Expr): Expr => algebra.power(node, algebra.number(2));
  const q = 2 * pair.turn === written.integral.n ? algebra.add(square(offset), height) : algebra.add(square(offset), square(height));
  const ratio = 2 * pair.turn === written.integral.n ? offset : algebra.divide(offset, height);
  const log = weighted(written, pair.log, () => algebra.call("LN", q));
  const atan = weighted(written, pair.atan, () => algebra.call("ATAN", ratio));
  return log === null || atan === null ? null : [...log, ...atan];
}

/** LN(ABS(a·xⁿ + b)) and LN(ABS((t − 1)/(t + 1))) terms. */
function realTerms(written: Written, denominator: RationalPolynomial): Expr[] | null {
  const { algebra, polynomial } = written.tools;
  const logAbs = weighted(written, written.integral.logAbs, () => {
    const d = polynomial(denominator);
    return d === null ? null : algebra.call("LN", algebra.call("ABS", d));
  });
  const ratio = weighted(written, written.integral.realRatio, () => {
    const t = scaledX(written);
    const one = algebra.number(1);
    return t === null ? null : algebra.call("LN", algebra.call("ABS", algebra.divide(algebra.subtract(t, one), algebra.add(t, one))));
  });
  return logAbs === null || ratio === null ? null : [...logAbs, ...ratio];
}

/** Whether D is a·xⁿ + b with nothing between its end coefficients. */
const isBinomial = (denominator: RationalPolynomial): boolean => denominator.slice(1, -1).every(isZero);

/** ∫p/D for a binomial D = a·xⁿ + b (n ≥ 3, deg p < n); else null. */
export function binomialFractionText(tools: BinomialTools, p: RationalPolynomial, denominator: RationalPolynomial): Expr | null {
  const n = denominator.length - 1;
  const [b = ONE, a = ONE] = [denominator[0], denominator[n]];
  if (!isBinomial(denominator)) return null;
  const integral = binomialIntegral(p, a, b, n);
  if (integral === null) return null;
  const written: Written = { tools, integral };
  const pairs = integral.pairs.map((pair) => pairTerms(written, pair));
  const real = realTerms(written, denominator);
  const known = pairs.filter((terms): terms is Expr[] => terms !== null);
  if (real === null || known.length !== pairs.length) return null;
  const terms = [...real, ...known.flat()];
  return terms.length === 0 ? tools.algebra.number(0) : balancedSum(tools.algebra, terms);
}

/** N/Dᵏ over the body's D; null where N cannot be written. */
function rationalTermExpr(tools: BinomialTools, denominator: Expr, term: RationalTerm): Expr | null {
  const top = tools.polynomial(term.numerator);
  const below = term.power === 1 ? denominator : tools.algebra.power(denominator, tools.algebra.number(term.power));
  return top === null ? null : tools.algebra.divide(top, below);
}

/** ∫p/Dᵐ for a binomial D (n ≥ 3, deg p < n, m ≥ 2): Hermite's rational part Σ Nₖ/Dᵏ, then ∫r/D by the rule above; else null. */
export function binomialPowerText(tools: BinomialTools, p: RationalPolynomial, denominator: RationalPolynomial, power: number): Expr | null {
  const reduced = isBinomial(denominator) ? hermiteReduction(p, denominator, power) : null;
  const d = tools.polynomial(denominator);
  if (reduced === null || d === null) return null;
  const rational = reduced.rational.map((term) => rationalTermExpr(tools, d, term));
  const rest = reduced.remainder.length === 0 ? [] : [binomialFractionText(tools, reduced.remainder, denominator)];
  const terms = [...rational, ...rest];
  const known = terms.filter((term): term is Expr => term !== null);
  if (known.length !== terms.length) return null;
  return known.length === 0 ? tools.algebra.number(0) : balancedSum(tools.algebra, known);
}

/** D as c·Bᵐ, m ≥ 2, for a binomial B: B is D over gcd(D, D′), checked by expanding back; else null. */
function binomialPowerOf(denominator: RationalPolynomial): { base: Fraction[]; power: number; scale: Fraction } | null {
  const repeated = polyGcd(denominator, polyDerivative(denominator));
  if (repeated.length < 2) return null;
  const base = polyDivide(denominator, repeated).quotient;
  const power = (denominator.length - 1) / (base.length - 1);
  if (!Number.isInteger(power) || !isBinomial(base)) return null;
  const scale = divide(leading(denominator), leading(polyPower(base, power)));
  return polySubtract(polyScale(polyPower(base, power), scale), denominator).length === 0 ? { base, power, scale } : null;
}

/** ∫p/D for D = c·Bᵐ, B a binomial (n ≥ 3), m ≥ 2, deg p < deg D: the reducible binomials APART splits apart; else null. */
export function binomialPowerRatioText(tools: BinomialTools, p: RationalPolynomial, denominator: RationalPolynomial): Expr | null {
  const split = binomialPowerOf(denominator);
  return split === null ? null : binomialPowerText(tools, polyScale(p, divide(ONE, split.scale)), split.base, split.power);
}
