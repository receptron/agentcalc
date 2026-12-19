/**
 * The normal fit's expected shortfall, `μ − σ φ(Φ⁻¹(α)) / α`, kept finite where only its scaled term overflows. Pure.
 */

import { normalDensity } from "./distribution-math";
import { sumOfProducts } from "./exact-residual-math";
import type { LossTail } from "./loss-tail-math";

/** `mean − (spread · φ(z)) / tail` as written where that term is finite or the mean or spread is not; else the factor
 *  φ(z) / tail rounded once and the sum rounded once, as spread times the rounded factor can round to the largest double. */
export function normalShortfall(mean: number, spread: number, { z, tail }: LossTail): number {
  const density = normalDensity(z);
  const scaledTerm = (spread * density) / tail;
  const written = Number.isFinite(scaledTerm) || !Number.isFinite(mean) || !Number.isFinite(spread);
  return written ? mean - scaledTerm : sumOfProducts(mean, [spread], [-(density / tail)]);
}
