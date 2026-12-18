/**
 * A location plus a scale times a standardized quantile, kept finite where only the product overflows. Pure.
 */

/** location + scale · z, and twice its halves only where scale · z overflows: there scale is far from subnormal, so
 *  halving is exact and the halved sum rounds as the sum would with an unbounded exponent. */
export function locationPlusScaled(location: number, scale: number, z: number): number {
  const product = scale * z;
  return Number.isFinite(product) ? location + product : 2 * (location / 2 + (scale / 2) * z);
}
