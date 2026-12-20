/**
 * How far each working multiplier of the active-set search can be from its exact value: the rounding the gradient's
 * own noise carries into it, and the error the least-squares solve leaves in it. Pure.
 */

/** Each multiplier's rounding, given `reach` (per gradient entry k, the multipliers a unit change of g_k makes), the
 *  gradient's noise, and the exact residual of Nᵀ·λ = −g at the computed λ. The solve's error is that residual carried
 *  back through the same map, so a multiplier that is exactly 0 but solved as a tiny negative is read as rounding. */
export function multiplierRounding(reach: readonly (readonly number[])[], noise: readonly number[], residual: readonly number[]): number[] {
  const width = reach[0]?.length ?? 0;
  return Array.from({ length: width }, (_, i) =>
    reach.reduce((sum, column, k) => sum + Math.abs(column[i] ?? 0) * ((noise[k] ?? 0) + Math.abs(residual[k] ?? 0)), 0),
  );
}
