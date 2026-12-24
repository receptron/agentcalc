/**
 * A robust covariance and the covariance its Wald test reads. Where the variances come from the exact scores
 * (exact-scores-math.ts), the Wald test still reads the doubles' covariance, as before #525: inverting the exact
 * scores' rounded Gram matrix can move an F far from its value where the block is near singular, and the doubles'
 * arithmetic decides which blocks have no inverse. Pure.
 */

/** A covariance and, where its variances come from the exact scores, the doubles' covariance the Wald test reads. */
export type WaldCovariance = number[][] & { readonly forWald?: number[][] };

/** The exact scores' covariance, carrying the doubles' one for the Wald test. */
export const withWaldCovariance = (exact: number[][], doubles: number[][]): WaldCovariance => Object.assign(exact, { forWald: doubles });

/** The covariance the Wald test reads. */
export const waldCovarianceOf = (covariance: WaldCovariance): number[][] => covariance.forWald ?? covariance;

/** Both covariances transformed alike, as a positive factor or a change of units does. */
export const mappedWaldCovariance = (covariance: WaldCovariance, map: (matrix: number[][]) => number[][]): WaldCovariance =>
  covariance.forWald === undefined ? map(covariance) : withWaldCovariance(map(covariance), map(covariance.forWald));
