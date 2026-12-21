/**
 * The maximum of a log-likelihood with no closed form, by the restarted Nelder-Mead simplex MINIMIZE
 * uses, from each of several starts (a likelihood with a shape can have more than one peak), keeping
 * the highest that converged.
 */

import { restartedSimplex } from "./minimize-math";
import type { Box, NelderMeadResult } from "./nelder-mead-math";

/** A start's coordinate this near 0 is rounding left by the formula that made it, and is taken as 0. */
const START_ROUNDING = 1e-12;

/** scipy's first simplex steps a nonzero coordinate by a share of itself, so a start of 1e-16 for 0 would
 *  leave the simplex flat in that coordinate, and the climb would stop where it began. */
const unflattened = (start: number[]): number[] => start.map((x) => (Math.abs(x) <= START_ROUNDING ? 0 : x));

/** The climb from each start, in the order of the starts, converged or not. */
export function simplexClimbs(logLikelihood: (x: number[]) => number, starts: number[][], bounds?: Box): NelderMeadResult[] {
  const loss = (x: number[]) => -logLikelihood(x);
  return starts.map((start) => restartedSimplex(loss, unflattened(start), bounds));
}

/** The point of highest `logLikelihood` over the starts, among the converged, finite and `admissible` peaks; null without one. */
export function simplexMaximum(
  logLikelihood: (x: number[]) => number,
  starts: number[][],
  bounds?: Box,
  admissible: (x: number[]) => boolean = () => true,
): number[] | null {
  const peaks = simplexClimbs(logLikelihood, starts, bounds).filter((peak) => peak.converged && Number.isFinite(peak.value) && admissible(peak.x));
  const best = peaks.reduce<NelderMeadResult | null>((highest, peak) => (highest === null || peak.value < highest.value ? peak : highest), null);
  return best === null ? null : best.x;
}
