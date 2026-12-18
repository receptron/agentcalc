/**
 * The normal fit's expected shortfall, `μ − σ φ(Φ⁻¹(α)) / α`, kept finite where only its scaled term overflows. Pure.
 */

import { normalDensity, normalQuantile } from "./distribution-math";
import { locationPlusScaled } from "./location-scale-math";

/** `mean − (spread · φ(z)) / tail` as written where that term is finite; else the factor φ(z) / tail rounded once
 *  and the sum rounded once, so a mean that brings the answer below the largest double keeps it. */
export function normalShortfall(mean: number, spread: number, tail: number): number {
  const density = normalDensity(normalQuantile(tail));
  const scaledTerm = (spread * density) / tail;
  return Number.isFinite(scaledTerm) ? mean - scaledTerm : locationPlusScaled(mean, spread, -(density / tail));
}
