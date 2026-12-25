/**
 * A robust covariance and what its Wald test reads. Where the variances come from the exact scores
 * (exact-scores-math.ts), the Wald test reads those scores' numerators (exact-wald-math.ts), so the tested block's
 * singularity and bᵀV⁻¹b are decided without rounding, from the score rows' sums past that route's work budget; past
 * theirs the score rows decide only whether the block is singular, and past that too it reads the doubles' covariance,
 * with a robust covariance's proved rank bound where it has one. Pure.
 */

import type { ExactWald } from "./exact-wald-math";

/** What a robust covariance tells its Wald test beyond the entries: a proved bound on its rank (Infinity where none is
 *  known). Its presence also marks the doubles' F as a robust one, which is #NUM! when negative or not finite. */
export interface RobustWald {
  readonly rankBound: number;
}

/** A covariance and, where its variances come from the exact scores, the doubles' covariance and the exact scores the
 *  Wald test reads; from a robust producer, its rank bound. */
export type WaldCovariance = number[][] & { readonly forWald?: number[][]; readonly exactWald?: ExactWald; readonly robust?: RobustWald };

/** The exact scores' covariance, carrying the doubles' one and the exact scores for the Wald test. */
export const withWaldCovariance = (exact: number[][], doubles: number[][], wald: ExactWald): WaldCovariance =>
  Object.assign(exact, { forWald: doubles, exactWald: wald, robust: { rankBound: Infinity } });

/** A robust covariance formed in doubles alone, with its proved rank bound where there is one. */
export const withRobustDoubles = (doubles: number[][], rankBound: number | null): WaldCovariance =>
  Object.assign(doubles, { robust: { rankBound: rankBound ?? Infinity } });

/** The covariance the doubles' Wald test reads. */
export const waldCovarianceOf = (covariance: WaldCovariance): number[][] => covariance.forWald ?? covariance;
