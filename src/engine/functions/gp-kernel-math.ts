/**
 * The covariance of a Gaussian process between two sets of points, as scikit-learn 1.10.0's
 * ConstantKernel() * k + WhiteKernel() computes it, for k its RBF, Matern (ν 0.5, 1.5, 2.5) or
 * RationalQuadratic, each with one length scale. The arithmetic follows scikit-learn's step for step
 * (pdist/cdist of the points over the length scale, then the kernel's formula) so the matrices agree
 * to the last digits. Pure.
 */

import type { Matrix } from "./matrix-math";

export type KernelKind = "rbf" | "matern" | "rational_quadratic";

export const KERNEL_KINDS: readonly KernelKind[] = ["rbf", "matern", "rational_quadratic"];

export const MATERN_SMOOTHNESSES: readonly number[] = [0.5, 1.5, 2.5];

/** A hyperparameter scikit-learn can fit (Matérn's ν is not one). */
export type Adjustable = "amplitude" | "lengthScale" | "shape" | "noise";

export interface KernelSettings {
  kind: KernelKind;
  amplitude: number;
  lengthScale: number;
  /** Matérn's ν, or the rational quadratic's α; unused by the RBF. */
  shape: number;
  noise: number;
}

const ROUGH = 0.5;
const ONCE_DIFFERENTIABLE = 1.5;
const MATERN_ONCE_FACTOR = Math.sqrt(3);
const MATERN_TWICE_FACTOR = Math.sqrt(5);
const MATERN_TWICE_CUBE_DIVISOR = 3;
const HALF = 0.5;

export const squaredDistance = (left: readonly number[], right: readonly number[]): number =>
  left.reduce((sum, value, index) => sum + (value - (right[index] ?? 0)) ** 2, 0);

export const scaled = (points: Matrix, lengthScale: number): Matrix => points.map((point) => point.map((value) => value / lengthScale));

/** scikit-learn's Matern for ν 0.5, 1.5 and 2.5, from the distance over the length scale. Where exp(−k) is 0 the
 *  correlation is its limit 0: the polynomial can overflow there (an infinite distance, or k² past the largest
 *  double), and Infinity · 0 would be NaN, which scikit-learn's own formula gives and its Cholesky then refuses. */
function maternAt(distance: number, smoothness: number): number {
  if (smoothness === ROUGH) return Math.exp(-distance);
  const k = distance * (smoothness === ONCE_DIFFERENTIABLE ? MATERN_ONCE_FACTOR : MATERN_TWICE_FACTOR);
  const decay = Math.exp(-k);
  if (decay === 0) return 0;
  return smoothness === ONCE_DIFFERENTIABLE ? (1 + k) * decay : (1 + k + k ** 2 / MATERN_TWICE_CUBE_DIVISOR) * decay;
}

/** How the rational quadratic is computed: scikit-learn's (1 + d²/(2αl²))^−α, or exp(−α · log1p(d²/(2αl²))), whose
 *  rounding α does not amplify. The other kernels are the same in both. */
export type CorrelationForm = "power form" | "log1p form";

const rationalQuadratic = (scaledDistance: number, shape: number, form: CorrelationForm): number =>
  form === "power form" ? (1 + scaledDistance) ** -shape : Math.exp(-shape * Math.log1p(scaledDistance));

/** k between each point of `left` (rows) and each of `right` (columns), before the amplitude. */
export function correlations(settings: KernelSettings, left: Matrix, right: Matrix, form: CorrelationForm = "power form"): Matrix {
  const { kind, lengthScale, shape } = settings;
  if (kind === "rational_quadratic") {
    const divisor = 2 * shape * lengthScale ** 2;
    return left.map((a) => right.map((b) => rationalQuadratic(squaredDistance(a, b) / divisor, shape, form)));
  }
  const near = scaled(left, lengthScale);
  const far = scaled(right, lengthScale);
  if (kind === "rbf") return near.map((a) => far.map((b) => Math.exp(-HALF * squaredDistance(a, b))));
  return near.map((a) => far.map((b) => maternAt(Math.sqrt(squaredDistance(a, b)), shape)));
}

/** The training points' covariance: amplitude · k, the white noise on the diagonal, k's diagonal exactly 1 as
 *  scikit-learn's squareform leaves it. */
export function trainingCovariance(settings: KernelSettings, points: Matrix, form: CorrelationForm = "power form"): Matrix {
  const k = correlations(settings, points, points, form);
  return k.map((row, i) => row.map((value, j) => (i === j ? settings.amplitude + settings.noise : settings.amplitude * value)));
}

/** The covariance of new points with the training points, a row per new point: amplitude · k (white noise is
 *  0 between different sets of points in scikit-learn). */
export const crossCovariance = (settings: KernelSettings, asked: Matrix, points: Matrix): Matrix =>
  correlations(settings, asked, points).map((row) => row.map((value) => settings.amplitude * value));

/** A new point's own variance: the amplitude plus the white noise. */
export const ownVariance = (settings: KernelSettings): number => settings.amplitude + settings.noise;

const roundTripped = (value: number): number => Math.exp(Math.log(value));

/** The settings as scikit-learn's kernel holds them after fit: every adjustable hyperparameter set back from its
 *  log (kernel_.theta), so 0.1 becomes 0.10000000000000002; Matérn's ν is not adjustable and stays. */
export const asScikitLearnKeepsThem = (settings: KernelSettings): KernelSettings => ({
  kind: settings.kind,
  amplitude: roundTripped(settings.amplitude),
  lengthScale: roundTripped(settings.lengthScale),
  shape: settings.kind === "rational_quadratic" ? roundTripped(settings.shape) : settings.shape,
  noise: roundTripped(settings.noise),
});
