/**
 * How far each working multiplier of the active-set search can be from its exact value: the rounding the gradient's
 * own noise carries into it, and the error the least-squares solve leaves in it. Pure.
 */

import { exactDot } from "./exact-residual-math";
const sumOfProducts = (u: readonly number[], v: readonly number[]): number => u.reduce((sum, value, at) => sum + Math.abs(value * (v[at] ?? 0)), 0);

/** Each multiplier's rounding, given `reach` (per gradient entry k, the multipliers a unit change of g_k makes, over
 *  the shifted equations), the gradient's noise, the exact residual r of Nᵀ·λ = −g at the computed λ, and `share`,
 *  the rounding of a computed sum relative to its terms. With N of full column rank the exact λ is the computed one
 *  plus Σ_k reach_k·r_k: that correction is summed exactly and signed, so terms that cancel cancel, and allowed
 *  `share` of its terms for the rounding of reach itself. */
export function multiplierRounding(reach: readonly (readonly number[])[], noise: readonly number[], residual: readonly number[], share: number): number[] {
  const width = reach[0]?.length ?? 0;
  return Array.from({ length: width }, (_, i) => {
    const reachOfI = reach.map((column) => column[i] ?? 0);
    const correction = exactDot(reachOfI, residual);
    return sumOfProducts(reachOfI, noise) + Math.abs(correction) + share * sumOfProducts(reachOfI, residual);
  });
}
