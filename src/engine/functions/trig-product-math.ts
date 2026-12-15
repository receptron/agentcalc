/**
 * A product of powers of SIN and COS of linear angles as an exact sum of SIN and COS of linear angles, by the
 * product-to-sum formulas (Abramowitz & Stegun 4.3.31–4.3.33), and that sum integrated term by term. Pure.
 */

import type { TrigName } from "./exp-trig-integral-math";
import type { Fraction } from "./rational-math";
import { add, divide, fraction, isZero, multiply, negate, ONE, subtract, ZERO } from "./rational-polynomial-math";

/** kind(slope·x + intercept)^power. */
export interface TrigFactor {
  kind: TrigName;
  slope: Fraction;
  intercept: Fraction;
  power: number;
}

/** coefficient·kind(slope·x + intercept). */
export interface TrigTerm {
  kind: TrigName;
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

const isNegativeAngle = ({ slope, intercept }: TrigTerm): boolean => slope.numerator < 0n || (slope.numerator === 0n && intercept.numerator < 0n);

/** The term with its angle turned nonnegative, by sin(−θ) = −sin θ and cos(−θ) = cos θ. */
function normalized(term: TrigTerm): TrigTerm {
  if (!isNegativeAngle(term)) return term;
  const coefficient = term.kind === "SIN" ? negate(term.coefficient) : term.coefficient;
  return { ...term, slope: negate(term.slope), intercept: negate(term.intercept), coefficient };
}

const keyOf = ({ kind, slope, intercept }: TrigTerm): string =>
  [kind, slope.numerator, slope.denominator, intercept.numerator, intercept.denominator].map(String).join(":");

const isVanishing = (term: TrigTerm): boolean => isZero(term.coefficient) || (term.kind === "SIN" && isZero(term.slope) && isZero(term.intercept));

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

/** The two terms of p·q for one term each, by the product-to-sum formulas. */
function productOfTerms(p: TrigTerm, q: TrigTerm): TrigTerm[] {
  const half = multiply(multiply(p.coefficient, q.coefficient), HALF);
  const sum = { slope: add(p.slope, q.slope), intercept: add(p.intercept, q.intercept) };
  const difference = { slope: subtract(p.slope, q.slope), intercept: subtract(p.intercept, q.intercept) };
  if (p.kind === q.kind) {
    const sign = p.kind === "SIN" ? negate(half) : half;
    return [
      { kind: "COS", ...difference, coefficient: half },
      { kind: "COS", ...sum, coefficient: sign },
    ];
  }
  const [sine, cosine] = p.kind === "SIN" ? [p, q] : [q, p];
  const angle = { slope: subtract(sine.slope, cosine.slope), intercept: subtract(sine.intercept, cosine.intercept) };
  return [
    { kind: "SIN", ...sum, coefficient: half },
    { kind: "SIN", ...angle, coefficient: half },
  ];
}

const timesFactor = (terms: readonly TrigTerm[], factor: TrigTerm): TrigTerm[] => merged(terms.flatMap((term) => productOfTerms(term, factor)));

/** Π factors as Σ coefficient·kind(slope·x + intercept), merged and normalized; null past MAX_TRIG_DEGREE or a power below 1. */
export function linearizedTrigProduct(factors: readonly TrigFactor[]): TrigTerm[] | null {
  const degree = factors.reduce((sum, { power }) => sum + power, 0);
  if (degree > MAX_TRIG_DEGREE || factors.some(({ power }) => !Number.isInteger(power) || power < 1)) return null;
  const one: TrigTerm = { kind: "COS", slope: ZERO, intercept: ZERO, coefficient: ONE };
  const repeated = factors.flatMap(({ power, ...factor }) => Array.from({ length: power }, () => ({ ...factor, coefficient: ONE })));
  return repeated.reduce<TrigTerm[]>((terms, factor) => timesFactor(terms, factor), [one]);
}

/** ∫ of one term with a nonzero slope: −c/α·COS for SIN, c/α·SIN for COS. */
function integratedTerm(term: TrigTerm): TrigTerm {
  const scale = divide(term.coefficient, term.slope);
  return term.kind === "SIN" ? { ...term, kind: "COS", coefficient: negate(scale) } : { ...term, kind: "SIN", coefficient: scale };
}

/** ∫ Σ terms: the terms with a slope integrated, and those without left as constants that multiply x. */
export const integratedTrigTerms = (terms: readonly TrigTerm[]): IntegratedTrig => ({
  terms: terms.filter((term) => !isZero(term.slope)).map(integratedTerm),
  linear: terms.filter((term) => isZero(term.slope)),
});
