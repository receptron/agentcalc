/**
 * The incomplete beta continued fraction's coefficients. Each is a ratio of two products of shapes, and for a first
 * shape near the largest number both products overflow, making the coefficient Infinity / Infinity. Where neither
 * product overflows they are taken as products, as before; otherwise as a product of ratios near 1, which cannot.
 */

const bothFinite = (numerator: number, divisor: number): boolean => Number.isFinite(numerator) && Number.isFinite(divisor);

/** The m-th even coefficient, m (b − m) x / ((a + 2m − 1)(a + 2m)). */
export function evenCoefficient(m: number, x: number, a: number, b: number): number {
  const numerator = m * (b - m) * x;
  const divisor = (a + 2 * m - 1) * (a + 2 * m);
  if (bothFinite(numerator, divisor)) return numerator / divisor;
  return ((m * x) / (a + 2 * m)) * ((b - m) / (a + 2 * m - 1));
}

/** The m-th odd coefficient, −(a + m)(a + b + m) x / ((a + 2m)(a + 2m + 1)). */
export function oddCoefficient(m: number, x: number, a: number, b: number): number {
  const product = -(a + m) * (a + b + m);
  const divisor = (a + 2 * m) * (a + 2 * m + 1);
  if (bothFinite(product, divisor)) return (product * x) / divisor;
  return -((a + m) / (a + 2 * m)) * ((a + b + m) / (a + 2 * m + 1)) * x;
}
