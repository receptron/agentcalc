/**
 * The covariance of maximum-likelihood estimates as the inverse of the outer product of the per-point score
 * (statsmodels' cov_type="opg"), the score taken by central differences of each point's log-likelihood.
 */

import { dot } from "./linear-algebra-math";
import { inverse, type Matrix } from "./matrix-math";
import { differenceStep } from "./quasi-newton-math";

/** Each point's log-likelihood at a parameter set; NaN entries where it cannot be evaluated. */
export type PointLikelihoods = (params: readonly number[]) => number[];

/** The derivative of each point's log-likelihood in one parameter: central, one-sided where a side cannot run. */
function scoreColumn(likelihoods: PointLikelihoods, params: readonly number[], here: readonly number[], index: number): number[] {
  const step = differenceStep(params[index] ?? 0);
  const at = (delta: number): number[] => likelihoods(params.map((value, j) => (j === index ? value + delta : value)));
  const [up, down] = [at(step), at(-step)];
  return here.map((centre, t) => {
    const [above, below] = [up[t] ?? Number.NaN, down[t] ?? Number.NaN];
    if (Number.isFinite(above) && Number.isFinite(below)) return (above - below) / (2 * step);
    return Number.isFinite(above) ? (above - centre) / step : (centre - below) / step;
  });
}

/** The inverse of the score's outer product; null when it is singular or cannot be evaluated. */
export function outerProductCovariance(likelihoods: PointLikelihoods, params: readonly number[]): Matrix | null {
  const here = likelihoods(params);
  const columns = params.map((_, index) => scoreColumn(likelihoods, params, here, index));
  const information = columns.map((left) => columns.map((right) => dot(left, right)));
  const inverted = inverse(information);
  return Array.isArray(inverted) && inverted.flat().every(Number.isFinite) ? inverted : null;
}
