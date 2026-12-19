/**
 * A location plus a scale times a standardized quantile, kept finite where only the product overflows. Pure.
 */

import { sumOfProducts } from "./exact-residual-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

/** location + scale · z, and the sum rounded once only where a finite z's product overflows, so a location that
 *  cancels the product keeps the product's lost bits. */
export function locationPlusScaled(location: number, scale: number, z: number): number {
  const product = scale * z;
  return Number.isFinite(product) || !Number.isFinite(z) ? location + product : sumOfProducts(location, [scale], [z]);
}

/** location + scale · z for a scale carried as mantissa · 2^exponent, rounded once, the power split between the factors.
 *  Exact only for an exponent in [0, 1024] and a mantissa and z each 0 or of magnitude in [2^-510, 2^510]: outside
 *  that a shifted factor can overflow or round. A non-finite z passes through as the plain sum. */
export function locationPlusScaledNumber(location: number, scale: ScaledNumber, z: number): number {
  const half = Math.floor(scale.exponent / 2);
  return sumOfProducts(location, [timesPowerOfTwo(scale.mantissa, half)], [timesPowerOfTwo(z, scale.exponent - half)]);
}
