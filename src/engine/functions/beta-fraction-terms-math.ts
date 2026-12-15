/**
 * The coefficients of the incomplete beta's continued fraction. For a shape near the largest number the products
 * of shapes overflow before x scales them back (∞ · x, or ∞ · 0 when x itself underflowed), so a coefficient that
 * comes out past the doubles is taken again with x applied first; every finite coefficient is the same as before.
 */

const unlessOverflowed = (direct: number, scaledFirst: () => number): number => (Number.isFinite(direct) ? direct : scaledFirst());

/** The even coefficient m(b − m)x / ((a + 2m − 1)(a + 2m)). */
export const evenTerm = (m: number, x: number, a: number, b: number): number =>
  unlessOverflowed((m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), () => (m * ((b - m) * x)) / ((a + 2 * m - 1) * (a + 2 * m)));

/** The odd coefficient −(a + m)(a + b + m)x / ((a + 2m)(a + 2m + 1)). */
export const oddTerm = (m: number, x: number, a: number, b: number): number =>
  unlessOverflowed((-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1)), () => (-(a + m) * ((a + b + m) * x)) / ((a + 2 * m) * (a + 2 * m + 1)));
