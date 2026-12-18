/**
 * A location plus a scale times a standardized quantile, kept finite where only the product overflows. Pure.
 */

import { sumOfProducts } from "./exact-residual-math";

/** location + scale · z, and the sum rounded once only where a finite z's product overflows, so a location that
 *  cancels the product keeps the product's lost bits. */
export function locationPlusScaled(location: number, scale: number, z: number): number {
  const product = scale * z;
  return Number.isFinite(product) || !Number.isFinite(z) ? location + product : sumOfProducts(location, [scale], [z]);
}
