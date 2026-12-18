/**
 * A location plus a scale times a standardized quantile, kept finite where only the product overflows. Pure.
 */

/** location + scale · z, and twice its halves only where a finite z's product overflows, so scale's halving is exact. */
export function locationPlusScaled(location: number, scale: number, z: number): number {
  const product = scale * z;
  return Number.isFinite(product) || !Number.isFinite(z) ? location + product : 2 * (location / 2 + (scale / 2) * z);
}
