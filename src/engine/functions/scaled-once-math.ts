/**
 * factor · P for a probability P whose last rounding can land in the subnormals, and a power-of-2 factor. A normal
 * product is taken as it stands, as the callers always had it; below the normals the computation is asked for
 * factor · P itself, which applies the factor before that rounding, so a doubled or halved tail is rounded once. Pure.
 */

import { SMALLEST_NORMAL } from "../decimalText";

/** factor · compute(1), from compute(factor) where that product is below the normals. */
export function scaledOnce(factor: number, compute: (scale: number) => number): number {
  const plain = compute(1);
  const product = factor * plain;
  if (Number.isNaN(plain) || product >= SMALLEST_NORMAL) return product;
  return compute(factor);
}
