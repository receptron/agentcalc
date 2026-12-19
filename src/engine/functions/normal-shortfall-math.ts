/**
 * The normal fit's expected shortfall, `μ − σ φ(Φ⁻¹(α)) / α`, kept finite where only its scaled term overflows. Pure.
 */

import { normalDensity } from "./distribution-math";
import { sumOfProducts } from "./exact-residual-math";
import type { LossTail } from "./loss-tail-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

const SQRT_2PI = Math.sqrt(2 * Math.PI);
const SMALLEST_NORMAL = 2 ** -1022;
// Lifts e^(−z²/4) far enough that its product with e^(−z²/4) / √(2π) is a normal double at every finite z a confidence gives.
const LIFT = 600;

/** φ(z) · 2^LIFT as the product of φ's two square-root factors, each a normal double where φ itself is subnormal. */
function liftedDensity(z: number): number {
  const root = Math.exp(-0.25 * z * z);
  return timesPowerOfTwo(root, LIFT) * (root / SQRT_2PI);
}

/** −φ(z) / tail as mantissa · 2^exponent: exponent 0 while φ is a normal double, else lifted, as a subnormal φ keeps
 *  too few bits for the spread to scale. */
export function shortfallFactor({ z, tail }: LossTail): ScaledNumber {
  const density = normalDensity(z);
  if (!(density > 0 && density < SMALLEST_NORMAL)) return { mantissa: -(density / tail), exponent: 0 };
  return { mantissa: -(liftedDensity(z) / tail), exponent: -LIFT };
}

/** `mean − (spread · φ(z)) / tail` as written where that term is finite or the mean or spread is not; else the factor
 *  φ(z) / tail rounded once and the sum rounded once, as spread times the rounded factor can round to the largest double.
 *  A subnormal φ(z) takes the lifted factor, the spread brought down by the same power, and the sum rounded once. */
export function normalShortfall(mean: number, spread: number, loss: LossTail): number {
  const factor = shortfallFactor(loss);
  if (factor.exponent !== 0) return sumOfProducts(mean, [timesPowerOfTwo(spread, factor.exponent)], [factor.mantissa]);
  const density = normalDensity(loss.z);
  const scaledTerm = (spread * density) / loss.tail;
  const written = Number.isFinite(scaledTerm) || !Number.isFinite(mean) || !Number.isFinite(spread);
  return written ? mean - scaledTerm : sumOfProducts(mean, [spread], [factor.mantissa]);
}
