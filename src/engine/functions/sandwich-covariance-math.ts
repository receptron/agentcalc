/**
 * The "robust" (sandwich) covariance of maximum-likelihood estimates as arch computes it: H⁻¹·S·H⁻¹ / n, H the
 * Hessian of the mean negative log-likelihood by statsmodels' approx_hess3 and S the sample covariance of the
 * per-point scores by statsmodels' forward-difference approx_fprime, with their steps.
 */

import { inverse, type Matrix } from "./matrix-math";
import type { PointLikelihoods } from "./score-covariance-math";

// statsmodels' steps: EPS^(1/s) × max(|x|, 0.1), s = 4 for the Hessian and 2 for the forward gradient.
const HESSIAN_ROOT = 4;
const GRADIENT_ROOT = 2;
const LEAST_SCALE = 0.1;

const stepsOf = (params: readonly number[], root: number): number[] =>
  params.map((value) => Number.EPSILON ** (1 / root) * Math.max(Math.abs(value), LEAST_SCALE));
const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
const timesMatrix = (left: Matrix, right: Matrix): Matrix =>
  left.map((row) => (right[0] ?? []).map((_, j) => row.reduce((sum, value, k) => sum + value * (right[k]?.[j] ?? 0), 0)));

/** x with ±steps[i] then ±steps[j] added in that order, as statsmodels' x + ee[i] + ee[j]. */
const shifted = (params: readonly number[], steps: readonly number[], i: number, j: number, signs: readonly [number, number]): number[] =>
  params.map((value, k) => value + (k === i ? signs[0] * (steps[i] ?? 0) : 0) + (k === j ? signs[1] * (steps[j] ?? 0) : 0));

/** approx_hess3 of a scalar function. */
function hessian(objective: (params: readonly number[]) => number, params: readonly number[]): Matrix {
  const steps = stepsOf(params, HESSIAN_ROOT);
  const entry = (i: number, j: number): number => {
    const at = (signs: readonly [number, number]): number => objective(shifted(params, steps, i, j, signs));
    return (at([1, 1]) - at([1, -1]) - (at([-1, 1]) - at([-1, -1]))) / (4 * (steps[i] ?? 1) * (steps[j] ?? 1));
  };
  const upper = params.map((_, i) => params.map((__, j) => (j >= i ? entry(i, j) : 0)));
  return upper.map((row, i) => row.map((value, j) => (j >= i ? value : (upper[j]?.[i] ?? 0))));
}

/** Each point's forward-difference score columns, one per parameter. */
function scoreColumns(negatives: (params: readonly number[]) => number[], params: readonly number[]): number[][] {
  const steps = stepsOf(params, GRADIENT_ROOT);
  const here = negatives(params);
  return params.map((_, k) =>
    negatives(params.map((value, j) => (j === k ? value + (steps[k] ?? 0) : value))).map((value, t) => (value - (here[t] ?? 0)) / (steps[k] ?? 1)),
  );
}

/** np.cov of the score columns: centred, divided by n − 1. */
function sampleCovariance(columns: readonly number[][]): Matrix {
  const centred = columns.map((column) => {
    const centre = total(column) / column.length;
    return column.map((value) => value - centre);
  });
  const divisor = (centred[0]?.length ?? 2) - 1;
  return centred.map((left) => centred.map((right) => total(left.map((value, t) => value * (right[t] ?? 0))) / divisor));
}

/** The sandwich covariance at a parameter set; null when the Hessian is singular or anything is not finite. */
export function sandwichCovariance(likelihoods: PointLikelihoods, params: readonly number[]): Matrix | null {
  const negatives = (at: readonly number[]): number[] => likelihoods(at).map((value) => -value);
  const points = likelihoods(params).length;
  const scaled = hessian((at) => total(negatives(at)), params).map((row) => row.map((value) => value / points));
  const inverted = inverse(scaled);
  if (!Array.isArray(inverted)) return null;
  const sandwich = timesMatrix(timesMatrix(inverted, sampleCovariance(scoreColumns(negatives, params))), inverted).map((row) =>
    row.map((value) => value / points),
  );
  return sandwich.flat().every(Number.isFinite) ? sandwich : null;
}
