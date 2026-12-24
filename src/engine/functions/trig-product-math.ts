/**
 * A product of powers of SIN and COS (or of SINH and COSH) of linear angles as an exact sum of SIN and COS (SINH and
 * COSH) of linear angles, by the product-to-sum formulas (Abramowitz & Stegun 4.3.31–4.3.33, 4.5.37–4.5.39), and that
 * sum integrated term by term. Pure.
 */

import type { Fraction } from "./rational-math";
import { add, divide, fraction, isZero, multiply, negate, ONE, subtract, ZERO } from "./rational-polynomial-math";

/** The functions a product is expanded over: one family at a time, the circular or the hyperbolic. */
export type WaveName = "SIN" | "COS" | "SINH" | "COSH";

/** kind(slope·x + intercept)^power. */
export interface TrigFactor {
  kind: WaveName;
  slope: Fraction;
  intercept: Fraction;
  power: number;
}

/** coefficient·kind(slope·x + intercept). */
export interface TrigTerm {
  kind: WaveName;
  slope: Fraction;
  intercept: Fraction;
  coefficient: Fraction;
}

export interface IntegratedTrig {
  /** The terms of the antiderivative with a nonzero slope. */
  terms: TrigTerm[];
  /** Terms with slope 0, each a constant that multiplies x. */
  linear: TrigTerm[];
}

/** The largest sum of powers taken: each power of 2 at most doubles the terms before they merge. */
export const MAX_TRIG_DEGREE = 12;

const HALF = fraction(1n, 2n);

const isOdd = (kind: WaveName): boolean => kind === "SIN" || kind === "SINH";
const isHyperbolic = (kind: WaveName): boolean => kind === "SINH" || kind === "COSH";
const evenOf = (kind: WaveName): WaveName => (isHyperbolic(kind) ? "COSH" : "COS");
const oddOf = (kind: WaveName): WaveName => (isHyperbolic(kind) ? "SINH" : "SIN");

const isNegativeAngle = ({ slope, intercept }: TrigTerm): boolean => slope.numerator < 0n || (slope.numerator === 0n && intercept.numerator < 0n);

/** The term with its angle turned nonnegative, by sin(−θ) = −sin θ and cos(−θ) = cos θ, and so for SINH and COSH. */
function normalized(term: TrigTerm): TrigTerm {
  if (!isNegativeAngle(term)) return term;
  const coefficient = isOdd(term.kind) ? negate(term.coefficient) : term.coefficient;
  return { ...term, slope: negate(term.slope), intercept: negate(term.intercept), coefficient };
}

const keyOf = ({ kind, slope, intercept }: TrigTerm): string =>
  [kind, slope.numerator, slope.denominator, intercept.numerator, intercept.denominator].map(String).join(":");

const isVanishing = (term: TrigTerm): boolean => isZero(term.coefficient) || (isOdd(term.kind) && isZero(term.slope) && isZero(term.intercept));

/** Normalized terms with equal kind and angle added together, zero terms dropped, in first-seen order. */
function merged(terms: readonly TrigTerm[]): TrigTerm[] {
  const sums = new Map<string, TrigTerm>();
  terms.map(normalized).forEach((term) => {
    const key = keyOf(term);
    const seen = sums.get(key);
    sums.set(key, seen === undefined ? term : { ...seen, coefficient: add(seen.coefficient, term.coefficient) });
  });
  return [...sums.values()].filter((term) => !isVanishing(term));
}

/**
 * The two terms of p·q for one term each of one family, by the product-to-sum formulas: an odd pair's half sits on
 * cos(A + B) negated but on cosh(A − B) negated, as sinh A·sinh B = ½(cosh(A + B) − cosh(A − B)).
 */
function productOfTerms(p: TrigTerm, q: TrigTerm): TrigTerm[] {
  const half = multiply(multiply(p.coefficient, q.coefficient), HALF);
  const sum = { slope: add(p.slope, q.slope), intercept: add(p.intercept, q.intercept) };
  const difference = { slope: subtract(p.slope, q.slope), intercept: subtract(p.intercept, q.intercept) };
  const [even, odd] = [evenOf(p.kind), oddOf(p.kind)];
  if (p.kind === q.kind) {
    const negated = isOdd(p.kind) ? negate(half) : half;
    const [onDifference, onSum] = isHyperbolic(p.kind) ? [negated, half] : [half, negated];
    return [
      { kind: even, ...difference, coefficient: onDifference },
      { kind: even, ...sum, coefficient: onSum },
    ];
  }
  const [sine, cosine] = isOdd(p.kind) ? [p, q] : [q, p];
  const angle = { slope: subtract(sine.slope, cosine.slope), intercept: subtract(sine.intercept, cosine.intercept) };
  return [
    { kind: odd, ...sum, coefficient: half },
    { kind: odd, ...angle, coefficient: half },
  ];
}

const timesFactor = (terms: readonly TrigTerm[], factor: TrigTerm): TrigTerm[] => merged(terms.flatMap((term) => productOfTerms(term, factor)));

/** Whether the factors are of one family, so the product-to-sum formulas apply to every pair. */
const isOneFamily = (factors: readonly TrigFactor[]): boolean => new Set(factors.map(({ kind }) => isHyperbolic(kind))).size <= 1;

/**
 * Π factors as Σ coefficient·kind(slope·x + intercept), merged and normalized; null past MAX_TRIG_DEGREE, for a power
 * below 1, or for circular and hyperbolic factors together.
 */
export function linearizedTrigProduct(factors: readonly TrigFactor[]): TrigTerm[] | null {
  const degree = factors.reduce((sum, { power }) => sum + power, 0);
  if (degree > MAX_TRIG_DEGREE || !isOneFamily(factors) || factors.some(({ power }) => !Number.isInteger(power) || power < 1)) return null;
  const one: TrigTerm = { kind: evenOf(factors[0]?.kind ?? "COS"), slope: ZERO, intercept: ZERO, coefficient: ONE };
  const repeated = factors.flatMap(({ power, ...factor }) => Array.from({ length: power }, () => ({ ...factor, coefficient: ONE })));
  return repeated.reduce<TrigTerm[]>((terms, factor) => timesFactor(terms, factor), [one]);
}

/** ∫ of one term with a nonzero slope: −c/α·COS for SIN, c/α·SIN for COS, c/α·COSH for SINH and c/α·SINH for COSH. */
function integratedTerm(term: TrigTerm): TrigTerm {
  const scale = divide(term.coefficient, term.slope);
  if (term.kind === "SIN") return { ...term, kind: "COS", coefficient: negate(scale) };
  return { ...term, kind: isOdd(term.kind) ? evenOf(term.kind) : oddOf(term.kind), coefficient: scale };
}

/** ∫ Σ terms: the terms with a slope integrated, and those without left as constants that multiply x. */
export const integratedTrigTerms = (terms: readonly TrigTerm[]): IntegratedTrig => ({
  terms: terms.filter((term) => !isZero(term.slope)).map(integratedTerm),
  linear: terms.filter((term) => isZero(term.slope)),
});
