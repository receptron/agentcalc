/**
 * Whether a GLM fit stands at an interior maximum. Inside the family's range the maximum is where the score
 * Xᵀa(y − μ) vanishes, a = w / (V(μ)·g′(μ)); a maximum on the range's edge (a mean of 0 under the identity link)
 * leaves a score that does not, however close IRLS's steps have settled. Each coefficient's score is measured
 * against the same sum with y − μ replaced by the room each has, y's and μ's distances from the edge (and their
 * rounding), so the test reads the same in any units and at either edge, does not vanish for a perfect fit, and
 * ignores a coefficient a row does not hold. Pure.
 */

// IRLS settles a step at 1e-11 of its coefficient; an interior fit's score is left far below this share of its
// scale, a maximum on the edge at around one row's share of it.
export const STATIONARY_SHARE = 1e-6;

/** The fit's parts the score reads: outcomes, means, weights, the design's columns, and the scoring factor a(μ, w). */
export interface ScoreInput {
  ys: readonly number[];
  means: readonly number[];
  weights: readonly number[];
  columns: readonly (readonly number[])[];
  /** w / (V(μ)·g′(μ)), the factor each residual takes in the score. */
  scoreFactor: (mean: number, weight: number) => number;
  /** A value's distance from the family's edge. */
  edgeDistance: (value: number) => number;
}

/** The room a residual y − μ has: y's and μ's distances from the edge, and the rounding of each. */
const residualRoom = (edgeDistance: (value: number) => number, y: number, mean: number): number =>
  edgeDistance(y) + edgeDistance(mean) + Number.EPSILON * (Math.abs(y) + Math.abs(mean));

/** Each coefficient's score over its scale; NaN where a sum is not finite. */
export function scoreShares({ ys, means, weights, columns, scoreFactor, edgeDistance }: ScoreInput): number[] {
  const factors = means.map((mean, row) => scoreFactor(mean, weights[row] ?? 1));
  return columns.map((column) => {
    const terms = column.map((entry, row) => ({ entry, factor: factors[row] ?? Number.NaN, y: ys[row] ?? 0, mean: means[row] ?? 0 }));
    const score = terms.reduce((total, { entry, factor, y, mean }) => total + (y - mean) * factor * entry, 0);
    const scale = terms.reduce((total, { entry, factor, y, mean }) => total + residualRoom(edgeDistance, y, mean) * Math.abs(factor * entry), 0);
    return scale === 0 ? 0 : Math.abs(score) / scale;
  });
}

/** Whether every coefficient's score vanishes to STATIONARY_SHARE of its scale. */
export const stationary = (input: ScoreInput): boolean => scoreShares(input).every((share) => share <= STATIONARY_SHARE);
