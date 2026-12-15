/**
 * The coefficients of the incomplete beta's continued fraction. For a shape near the largest number the products
 * of shapes overflow before x scales them back (∞ · x, or ∞ · 0 when x itself underflowed). On the lower side, where
 * x is small, a coefficient that comes out past the doubles is taken again with x applied first; every finite
 * coefficient is the same as before. The upper side keeps the direct coefficients: there x is near 1, the retry does
 * not make the fraction converge, and it would turn an overflow into a wrong finite answer.
 */

type Coefficient = (m: number, x: number, a: number, b: number) => number;

export interface FractionTerms {
  even: Coefficient;
  odd: Coefficient;
}

const unlessOverflowed = (direct: number, scaledFirst: () => number): number => (Number.isFinite(direct) ? direct : scaledFirst());

/** The even coefficient m(b − m)x / ((a + 2m − 1)(a + 2m)). */
const directEven: Coefficient = (m, x, a, b) => (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));

/** The odd coefficient −(a + m)(a + b + m)x / ((a + 2m)(a + 2m + 1)). */
const directOdd: Coefficient = (m, x, a, b) => (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));

export const evenTerm: Coefficient = (m, x, a, b) => unlessOverflowed(directEven(m, x, a, b), () => (m * ((b - m) * x)) / ((a + 2 * m - 1) * (a + 2 * m)));

export const oddTerm: Coefficient = (m, x, a, b) =>
  unlessOverflowed(directOdd(m, x, a, b), () => (-(a + m) * ((a + b + m) * x)) / ((a + 2 * m) * (a + 2 * m + 1)));

export const DIRECT_TERMS: FractionTerms = { even: directEven, odd: directOdd };
export const LOWER_SIDE_TERMS: FractionTerms = { even: evenTerm, odd: oddTerm };
