/**
 * The maximum of a log-likelihood with no closed form, by the restarted Nelder-Mead simplex MINIMIZE
 * uses, from each of several starts (a likelihood with a shape can have more than one peak), keeping
 * the highest that converged.
 */

import { restartedSimplex } from "./minimize-math";
import type { Box } from "./nelder-mead-math";

/** The point of highest `logLikelihood` over the starts, among the converged, finite and `admissible` peaks; null without one. */
export function simplexMaximum(
  logLikelihood: (x: number[]) => number,
  starts: number[][],
  bounds?: Box,
  admissible: (x: number[]) => boolean = () => true,
): number[] | null {
  const loss = (x: number[]) => -logLikelihood(x);
  const peaks = starts
    .map((start) => restartedSimplex(loss, start, bounds))
    .filter((peak) => peak.converged && Number.isFinite(peak.value) && admissible(peak.x));
  const best = peaks.reduce<(typeof peaks)[number] | null>((highest, peak) => (highest === null || peak.value < highest.value ? peak : highest), null);
  return best === null ? null : best.x;
}
