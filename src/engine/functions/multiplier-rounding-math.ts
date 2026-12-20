/**
 * How far each working multiplier of the active-set search can be from its exact value: the rounding the gradient's
 * own noise carries into it, and the rounding the least-squares solve leaves in it. Pure.
 */

import { largestMagnitude } from "./equilibration";

/** Each multiplier's rounding, given `reach` (per gradient entry k, the multipliers a unit change of g_k makes), the
 *  gradient, its noise, and `solveShare`, the share of a solution's largest entry that a solve gets wrong. Entry k
 *  carries its noise through reach_k, and the solve rounds the part g_k sets by solveShare of that part's largest
 *  multiplier: a multiplier that is exactly 0 can come out as a tiny negative there even where g_k has no noise. */
export function multiplierRounding(reach: readonly (readonly number[])[], gradient: readonly number[], noise: readonly number[], solveShare: number): number[] {
  const width = reach[0]?.length ?? 0;
  return Array.from({ length: width }, (_, i) =>
    reach.reduce((sum, column, k) => {
      const solved = solveShare * largestMagnitude(column) * Math.abs(gradient[k] ?? 0);
      return sum + Math.abs(column[i] ?? 0) * (noise[k] ?? 0) + solved;
    }, 0),
  );
}
