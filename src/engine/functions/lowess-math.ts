/**
 * The rules of LOWESS, step for step as statsmodels' Cython `_smoothers_lowess.lowess` fits each point
 * (statsmodels 0.15.0), over points sorted by x; `lowess` answers in the order the points came.
 */

export interface LowessOptions {
  frac: number;
  iterations: number;
  delta: number;
}

/** statsmodels' slack when it rounds frac·n down to a count of points. */
const FRAC_SLACK = 1e-10;
const FEWEST_NEIGHBOURS = 2;
/** A weight counts as present above this, as statsmodels counts its nonzero weights. */
const LEAST_WEIGHT = 1e-12;
/** The weighted spread of x is at least this, so a neighbourhood of one x does not divide by 0. */
const LEAST_SPREAD = 1e-12;
/** Residuals past this many median absolute residuals get no weight (Cleveland's bisquare). */
const BISQUARE_REACH = 6;

interface Window {
  left: number;
  right: number;
}

const at = (values: readonly number[], index: number): number => values[index] ?? Number.NaN;
const cube = (value: number): number => value * value * value;
const square = (value: number): number => value * value;

/** k: frac·n rounded down, at least 2 and at most n. */
export const neighbourCount = (frac: number, n: number): number => Math.min(Math.max(Math.trunc(frac * n + FRAC_SLACK), FEWEST_NEIGHBOURS), n);

/** statsmodels' update_neighborhood: slide the k points right while xval is past their middle; the radius to the farther end. */
function slideWindow(x: readonly number[], xval: number, window: Window): number {
  while (window.right < x.length && xval > (at(x, window.left) + at(x, window.right)) / 2) {
    window.left += 1;
    window.right += 1;
  }
  return Math.max(xval - at(x, window.left), at(x, window.right - 1) - xval);
}

interface Pass {
  x: readonly number[];
  y: readonly number[];
  robust: readonly number[];
  window: Window;
  /** The weights of the window's points, reused from point to point (the inner loops are the whole cost). */
  weights: Float64Array;
}

/** Tricube of the scaled distance times the robustness weight, normalised in pass.weights; false when fewer than two pass LEAST_WEIGHT. */
function localWeights(pass: Pass, xval: number, radius: number): boolean {
  const { x, robust, window, weights } = pass;
  let total = 0;
  let present = 0;
  for (let j = window.left; j < window.right; j += 1) {
    const weight = cube(1 - cube(Math.abs(at(x, j) - xval) / radius)) * at(robust, j);
    weights[j - window.left] = weight;
    total += weight;
    if (weight > LEAST_WEIGHT) present += 1;
  }
  if (present < FEWEST_NEIGHBOURS) return false;
  for (let w = 0; w < window.right - window.left; w += 1) weights[w] = (weights[w] ?? 0) / total;
  return true;
}

/** The weighted sum of term(j) over the window. */
function weightedSum(pass: Pass, term: (j: number) => number): number {
  let sum = 0;
  for (let j = pass.window.left; j < pass.window.right; j += 1) sum += (pass.weights[j - pass.window.left] ?? 0) * term(j);
  return sum;
}

/** statsmodels' calculate_y_fit: the weighted line through the window, at xval. */
function weightedLineAt(pass: Pass, xval: number): number {
  const { x, y } = pass;
  const mean = weightedSum(pass, (j) => at(x, j));
  const spread = Math.max(
    weightedSum(pass, (j) => square(at(x, j) - mean)),
    LEAST_SPREAD,
  );
  return weightedSum(pass, (j) => (1 + ((xval - mean) * (at(x, j) - mean)) / spread) * at(y, j));
}

/** The fit at point i: the weighted line, or y itself when the weights are too few. */
function fitAt(pass: Pass, i: number): number {
  const xval = at(pass.x, i);
  const radius = slideWindow(pass.x, xval, pass.window);
  return localWeights(pass, xval, radius) ? weightedLineAt(pass, xval) : at(pass.y, i);
}

/** statsmodels' interpolate_skipped_fits: the points between two fits on the straight line between them. */
function interpolateSkipped(x: readonly number[], fit: number[], i: number, lastFit: number): void {
  const span = at(x, i) - at(x, lastFit);
  for (let j = lastFit + 1; j < i; j += 1) {
    const share = (at(x, j) - at(x, lastFit)) / span;
    fit[j] = share * at(fit, i) + (1 - share) * at(fit, lastFit);
  }
}

/**
 * statsmodels' update_indices: points tied with the last fit copy it; the next fit is the last point
 * within delta (k is left where Python's for loop leaves it).
 */
function advance(x: readonly number[], fit: number[], delta: number, i: number): { next: number; lastFit: number } {
  const cut = at(x, i) + delta;
  let lastFit = i;
  let k = i;
  for (let j = i + 1; j < x.length; j += 1) {
    k = j;
    if (at(x, j) > cut) break;
    if (at(x, j) === at(x, lastFit)) {
      fit[j] = at(fit, lastFit);
      lastFit = j;
    }
  }
  return { next: Math.max(k - 1, lastFit + 1), lastFit };
}

/** One pass of local fits over the sorted points with the given robustness weights. */
function fitPass(x: readonly number[], y: readonly number[], robust: readonly number[], options: LowessOptions): number[] {
  const fit = x.map(() => 0);
  const k = neighbourCount(options.frac, x.length);
  const pass: Pass = { x, y, robust, window: { left: 0, right: k }, weights: new Float64Array(k) };
  let i = 0;
  let lastFit = -1;
  while (lastFit < x.length - 1) {
    fit[i] = fitAt(pass, i);
    if (lastFit < i - 1) interpolateSkipped(x, fit, i, lastFit);
    ({ next: i, lastFit } = advance(x, fit, options.delta, i));
  }
  return fit;
}

/** numpy's median: the middle value, or the mean of the two middle ones. */
function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? at(sorted, middle) : (at(sorted, middle - 1) + at(sorted, middle)) / 2;
}

/** statsmodels' calculate_residual_weights: bisquare of the residual over six median residuals, capped at 1. */
export function robustnessWeights(y: readonly number[], fit: readonly number[]): number[] {
  const residuals = y.map((value, j) => Math.abs(value - at(fit, j)));
  const middle = median(residuals);
  const scaled = residuals.map((residual) => (middle === 0 ? Number(residual > 0) : residual / (BISQUARE_REACH * middle)));
  return scaled.map((value) => square(1 - square(Math.min(value, 1))));
}

/** The fit over points already sorted by x: a first pass, then one per robustness iteration. */
function lowessSorted(x: readonly number[], y: readonly number[], options: LowessOptions): number[] {
  const start = {
    fit: fitPass(
      x,
      y,
      x.map(() => 1),
      options,
    ),
  };
  return Array.from({ length: options.iterations }).reduce<{ fit: number[] }>(({ fit }) => ({ fit: fitPass(x, y, robustnessWeights(y, fit), options) }), start)
    .fit;
}

/** LOWESS at each point, in the order the points came; points are sorted by x stably first. */
export function lowess(x: readonly number[], y: readonly number[], options: LowessOptions): number[] {
  const order = x.map((_, index) => index).toSorted((a, b) => at(x, a) - at(x, b));
  const fitted = lowessSorted(
    order.map((index) => at(x, index)),
    order.map((index) => at(y, index)),
    options,
  );
  const answer = x.map(() => 0);
  order.forEach((index, rank) => {
    answer[index] = at(fitted, rank);
  });
  return answer;
}
