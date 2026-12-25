/**
 * A robust covariance and what its Wald test reads. Where the variances come from the exact scores
 * (exact-scores-math.ts), the Wald test reads those scores' numerators (exact-wald-math.ts), so the tested block's
 * singularity and bᵀV⁻¹b are decided without rounding; past that route's work budget the score rows decide only whether
 * the block is singular, and past theirs too it reads the doubles' covariance, as before. Pure.
 */

import type { ExactWald } from "./exact-wald-math";

/** A covariance and, where its variances come from the exact scores, the doubles' covariance and the exact scores the
 *  Wald test reads. */
export type WaldCovariance = number[][] & { readonly forWald?: number[][]; readonly exactWald?: ExactWald };

/** The exact scores' covariance, carrying the doubles' one and the exact scores for the Wald test. */
export const withWaldCovariance = (exact: number[][], doubles: number[][], wald: ExactWald): WaldCovariance =>
  Object.assign(exact, { forWald: doubles, exactWald: wald });

/** The covariance the doubles' Wald test reads. */
export const waldCovarianceOf = (covariance: WaldCovariance): number[][] => covariance.forWald ?? covariance;

const timesFactor = (matrix: number[][], factor: number): number[][] => matrix.map((row) => row.map((value) => value * factor));

/** Both covariances, and the exact scores' factor, times a positive factor. */
export function scaledWaldCovariance(covariance: WaldCovariance, factor: number): WaldCovariance {
  const { forWald, exactWald } = covariance;
  if (forWald === undefined || exactWald === undefined) return timesFactor(covariance, factor);
  return withWaldCovariance(timesFactor(covariance, factor), timesFactor(forWald, factor), { ...exactWald, factor: exactWald.factor * factor });
}
