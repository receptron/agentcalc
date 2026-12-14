/**
 * The training covariance's derivative with respect to the log of each adjustable hyperparameter, as
 * scikit-learn 1.10.0's kernels return it with eval_gradient=True for ConstantKernel() * k + WhiteKernel():
 * the amplitude's is amplitude · k, the noise's noise on the diagonal, and k's own (length scale, α) times the
 * amplitude, each formula as scikit-learn writes it. Pure.
 */

import { correlations, scaled, squaredDistance, type Adjustable, type KernelSettings } from "./gp-kernel-math";
import type { Matrix } from "./matrix-math";

const MATERN_ROUGH = 0.5;
const MATERN_ONCE = 1.5;
const MATERN_ONCE_FACTOR = 3;
const MATERN_TWICE_FACTOR = 5;
const MATERN_TWICE_DIVISOR = 3;

/** Each pair's value from a rule on the pair's two points, over the training points. */
const pairwise = (points: Matrix, rule: (left: readonly number[], right: readonly number[]) => number): Matrix =>
  points.map((left) => points.map((right) => rule(left, right)));

/** scikit-learn's Matern length-scale derivative from D, the squared distance over the length scale (its dists**2). */
function maternLengthTerm(correlation: number, squared: number, smoothness: number): number {
  if (smoothness === MATERN_ROUGH) return squared === 0 ? 0 : correlation * (squared / Math.sqrt(squared));
  if (smoothness === MATERN_ONCE) return MATERN_ONCE_FACTOR * squared * Math.exp(-Math.sqrt(MATERN_ONCE_FACTOR * squared));
  const root = Math.sqrt(MATERN_TWICE_FACTOR * squared);
  return (MATERN_TWICE_FACTOR / MATERN_TWICE_DIVISOR) * squared * (root + 1) * Math.exp(-root);
}

/** The rational quadratic's r = d / (2 α l²), its base less 1, with the kernel's own divisor: scikit-learn's
 *  terms written through r, as d / (l² · base) = 2α · r / (1 + r), so no product past the largest double appears. */
function ratios({ lengthScale, shape }: KernelSettings, points: Matrix): Matrix {
  const divisor = 2 * shape * lengthScale ** 2;
  return pairwise(points, (a, b) => squaredDistance(a, b) / divisor);
}

/** d k / d log length_scale, before the amplitude. */
function lengthScaleTerms(settings: KernelSettings, points: Matrix, k: Matrix): Matrix {
  const { kind, lengthScale, shape } = settings;
  if (kind === "rational_quadratic") {
    return ratios(settings, points).map((row, i) => row.map((r, j) => (k[i]?.[j] ?? 0) * 2 * ((shape * r) / (1 + r))));
  }
  const near = scaled(points, lengthScale);
  if (kind === "rbf") return pairwise(near, squaredDistance).map((row, i) => row.map((d, j) => (k[i]?.[j] ?? 0) * d));
  const squared = pairwise(near, (a, b) => Math.sqrt(squaredDistance(a, b)) ** 2);
  return squared.map((row, i) => row.map((d, j) => maternLengthTerm(k[i]?.[j] ?? 0, d, shape)));
}

/** d k / d log α for the rational quadratic, before the amplitude. */
function shapeTerms(settings: KernelSettings, points: Matrix, k: Matrix): Matrix {
  const { shape } = settings;
  return ratios(settings, points).map((row, i) => row.map((r, j) => (k[i]?.[j] ?? 0) * shape * (r / (1 + r) - Math.log(1 + r))));
}

/** Zero on the diagonal, where a point's correlation with itself is 1 whatever k's own hyperparameters (a length
 *  scale squared to 0 would make it 0/0 there), and where the correlation is 0: every term is the correlation
 *  times a factor growing slower than it shrinks, so the limit is 0, where an overflowing distance gives NaN. */
const constantWhereFixed = (k: Matrix, terms: Matrix): Matrix => terms.map((row, i) => row.map((value, j) => (i === j || k[i]?.[j] === 0 ? 0 : value)));

/** d K / d log θ for each name in `free`, K the training covariance (the jitter is a constant and drops out). */
export function covarianceGradients(settings: KernelSettings, points: Matrix, free: readonly Adjustable[]): Matrix[] {
  const k = correlations(settings, points, points).map((row, i) => row.map((value, j) => (i === j ? 1 : value)));
  const times = (terms: Matrix): Matrix => terms.map((row) => row.map((value) => settings.amplitude * value));
  return free.map((name) => {
    if (name === "amplitude") return times(k);
    if (name === "noise") return k.map((row, i) => row.map((_value, j) => (i === j ? settings.noise : 0)));
    const terms = name === "lengthScale" ? lengthScaleTerms(settings, points, k) : shapeTerms(settings, points, k);
    return times(constantWhereFixed(k, terms));
  });
}
