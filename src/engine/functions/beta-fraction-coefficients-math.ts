/**
 * The incomplete beta continued fraction's coefficients. Each is a ratio of two products of shapes, and for a first
 * shape near the largest number both products overflow, making the coefficient Infinity / Infinity. Where neither
 * product overflows they are taken as products, as before; otherwise as a product of ratios near 1, which cannot.
 */

export type Coefficient = (m: number, x: number, a: number, b: number) => number;

export interface FractionCoefficients {
  even: Coefficient;
  odd: Coefficient;
}

const bothFinite = (numerator: number, divisor: number): boolean => Number.isFinite(numerator) && Number.isFinite(divisor);

const evenNumerator = (m: number, x: number, b: number): number => m * (b - m) * x;
const evenDivisor = (m: number, a: number): number => (a + 2 * m - 1) * (a + 2 * m);
const oddProduct = (m: number, a: number, b: number): number => -(a + m) * (a + b + m);
const oddDivisor = (m: number, a: number): number => (a + 2 * m) * (a + 2 * m + 1);

/** The m-th even coefficient as a ratio of products, non-finite where a product overflows. */
export const evenAsProducts: Coefficient = (m, x, a, b) => evenNumerator(m, x, b) / evenDivisor(m, a);

/** The m-th odd coefficient as a ratio of products, non-finite where a product overflows. */
export const oddAsProducts: Coefficient = (m, x, a, b) => (oddProduct(m, a, b) * x) / oddDivisor(m, a);

/** The m-th even coefficient, m (b − m) x / ((a + 2m − 1)(a + 2m)). */
export function evenCoefficient(m: number, x: number, a: number, b: number): number {
  const numerator = evenNumerator(m, x, b);
  const divisor = evenDivisor(m, a);
  if (bothFinite(numerator, divisor)) return numerator / divisor;
  return ((m * x) / (a + 2 * m)) * ((b - m) / (a + 2 * m - 1));
}

/** The m-th odd coefficient, −(a + m)(a + b + m) x / ((a + 2m)(a + 2m + 1)). */
export function oddCoefficient(m: number, x: number, a: number, b: number): number {
  const product = oddProduct(m, a, b);
  const divisor = oddDivisor(m, a);
  if (bothFinite(product, divisor)) return (product * x) / divisor;
  return -((a + m) / (a + 2 * m)) * ((a + b + m) / (a + 2 * m + 1)) * x;
}

const AS_PRODUCTS: FractionCoefficients = { even: evenAsProducts, odd: oddAsProducts };
const OVERFLOW_SAFE: FractionCoefficients = { even: evenCoefficient, odd: oddCoefficient };

/**
 * Past its turning point the fraction is on the wrong side of the symmetry and its answer cannot be trusted (it can
 * leave [0, 1]); there the products' overflow is kept, so the caller's answer stays an error.
 */
export const coefficientsFor = (pastTurningPoint: boolean): FractionCoefficients => (pastTurningPoint ? AS_PRODUCTS : OVERFLOW_SAFE);
