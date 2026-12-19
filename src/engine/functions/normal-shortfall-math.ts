/**
 * The normal fit's expected shortfall, `μ − σ φ(Φ⁻¹(α)) / α`, kept finite where only its scaled term overflows. Pure.
 */

import { normalDensity, normalQuantile } from "./distribution-math";
import { sumOfProducts } from "./exact-residual-math";

/** `mean − (spread · φ(z)) / tail` as written where that term is finite; else mean + spread · −(φ(z) / tail), the
 *  factor rounded once and the sum rounded once, as spread times the rounded factor can itself round to the largest double. */
export function normalShortfall(mean: number, spread: number, tail: number): number {
  const density = normalDensity(normalQuantile(tail));
  const scaledTerm = (spread * density) / tail;
  return Number.isFinite(scaledTerm) ? mean - scaledTerm : sumOfProducts(mean, [spread], [-(density / tail)]);
}
