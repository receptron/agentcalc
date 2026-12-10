/**
 * The rules of SAVGOL and CONVOLVE: scipy's `signal.savgol_filter` (its least-squares coefficients,
 * the ndimage edge modes and the "interp" edge fits) and numpy's `convolve` in its three modes.
 */

export const SAVGOL_MODES = ["interp", "mirror", "nearest", "constant", "wrap"] as const;
export type SavgolMode = (typeof SAVGOL_MODES)[number];

export const CONVOLVE_MODES = ["full", "same", "valid"] as const;
export type ConvolveMode = (typeof CONVOLVE_MODES)[number];

export interface SavgolOptions {
  window: number;
  order: number;
  deriv: number;
  delta: number;
  mode: SavgolMode;
}

const at = (values: readonly number[], index: number): number => values[index] ?? 0;
const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, index) => sum + value * at(right, index), 0);

/** Each new direction is taken off the earlier ones twice: the second pass removes what rounding left. */
const ORTHOGONALISING_PASSES = 2;

/** The Lanczos steps so far: orthonormal polynomials at the window's points, the last two's derivatives at pos, the weights summed. */
interface Lanczos {
  directions: number[][];
  before: number[];
  current: number[];
  beta: number;
  weights: number[];
}

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

/** `v` with every direction taken off it, twice over. */
function orthogonalised(v: readonly number[], directions: readonly number[][]): number[] {
  return Array.from({ length: ORTHOGONALISING_PASSES }).reduce<number[]>(
    (rest) =>
      directions.reduce((left, direction) => {
        const share = dot(direction, left);
        return left.map((value, j) => value - share * at(direction, j));
      }, rest),
    [...v],
  );
}

/**
 * One Lanczos step: β′·q′ = (x − α)·q − β·q_prev at the points, reorthogonalised, and the same recurrence for the
 * derivatives at pos, the m-th gaining m·q^(m−1).
 */
function lanczosStep(points: readonly number[], at0: number, step: Lanczos): Lanczos {
  const q = step.directions[step.directions.length - 1] ?? [];
  const previous = step.directions[step.directions.length - 2] ?? [];
  const alpha = sumOf(q.map((value, j) => at(points, j) * value * value));
  const raw = q.map((value, j) => (at(points, j) - alpha) * value - step.beta * at(previous, j));
  const v = orthogonalised(raw, step.directions);
  const beta = Math.sqrt(dot(v, v));
  const current = step.current.map((value, m) => ((at0 - alpha) * value + (m > 0 ? m * at(step.current, m - 1) : 0) - step.beta * at(step.before, m)) / beta);
  return { ...step, directions: [...step.directions, v.map((value) => value / beta)], before: step.current, current, beta };
}

/**
 * scipy's savgol_coeffs(window, order, deriv, delta, pos, use="dot"): the least-squares polynomial's deriv-th
 * derivative at pos as weights on the window's values, Σ q_k(j)·q_k^(deriv)(pos) over polynomials q_k
 * orthonormal over the window's points (Lanczos, reorthogonalised), which keeps the digits powers of the
 * positions lose at high orders. The points are scaled to [−1, 1] about the window's centre.
 */
export function savgolCoefficients(window: number, order: number, deriv: number, delta: number, pos: number): number[] {
  if (deriv > order) return Array.from({ length: window }, () => 0);
  const centre = (window - 1) / 2;
  const half = Math.max(centre, 1);
  const points = Array.from({ length: window }, (_, j) => (j - centre) / half);
  const at0 = (pos - centre) / half;
  const level = 1 / Math.sqrt(window);
  const first: Lanczos = {
    directions: [points.map(() => level)],
    before: Array.from({ length: deriv + 1 }, () => 0),
    current: Array.from({ length: deriv + 1 }, (_, m) => (m === 0 ? level : 0)),
    beta: 0,
    weights: points.map(() => 0),
  };
  const added = (step: Lanczos): number[] => {
    const q = step.directions[step.directions.length - 1] ?? [];
    return step.weights.map((weight, j) => weight + at(step.current, deriv) * at(q, j));
  };
  const last = Array.from({ length: order }).reduce<Lanczos>((step) => lanczosStep(points, at0, { ...step, weights: added(step) }), first);
  const stretch = (half * delta) ** deriv;
  return added(last).map((weight) => weight / stretch);
}

/** The index ndimage reads for a position outside 0 … n−1, or undefined for the constant 0. */
export function extendedIndex(index: number, n: number, mode: Exclude<SavgolMode, "interp">): number | undefined {
  if (index >= 0 && index < n) return index;
  if (mode === "constant") return undefined;
  if (mode === "nearest") return index < 0 ? 0 : n - 1;
  if (mode === "wrap") return ((index % n) + n) % n;
  if (n === 1) return 0;
  const period = 2 * n - 2;
  const folded = ((index % period) + period) % period;
  return folded < n ? folded : period - folded;
}

/** Each point's weighted window, the window starting floor((window−1)/2) points before it, as scipy's convolve1d places it. */
function filtered(values: readonly number[], coefficients: readonly number[], mode: Exclude<SavgolMode, "interp">): number[] {
  const before = Math.floor((coefficients.length - 1) / 2);
  return values.map((_, i) =>
    coefficients.reduce((sum, weight, j) => {
      const index = extendedIndex(i - before + j, values.length, mode);
      return sum + weight * (index === undefined ? 0 : at(values, index));
    }, 0),
  );
}

/** scipy's "interp" edges: the first and last window//2 points from the polynomial fitted to the first or last window. */
function withFittedEdges(values: readonly number[], inner: number[], options: SavgolOptions): number[] {
  const { window, order, deriv, delta } = options;
  const half = Math.floor(window / 2);
  const last = values.length - window;
  const edgeAt = (start: number, pos: number): number => dot(savgolCoefficients(window, order, deriv, delta, pos), values.slice(start, start + window));
  return inner.map((value, i) => {
    if (i < half) return edgeAt(0, i);
    if (i >= values.length - half) return edgeAt(last, i - last);
    return value;
  });
}

/** savgol_filter(values, window, order, deriv, delta, mode); "interp" needs window ≤ values.length (the caller checks). */
export function savgol(values: readonly number[], options: SavgolOptions): number[] {
  const centre = (options.window - 1) / 2;
  const pos = options.window % 2 === 1 ? centre : Math.floor(options.window / 2) - 0.5;
  const coefficients = savgolCoefficients(options.window, options.order, options.deriv, options.delta, pos);
  if (options.mode !== "interp") return filtered(values, coefficients, options.mode);
  return withFittedEdges(values, filtered(values, coefficients, "constant"), options);
}

/** numpy's convolve: the full sum of products, or its centred ("same") or overlapping ("valid") part. */
export function convolve(a: readonly number[], v: readonly number[], mode: ConvolveMode): number[] {
  const full = Array.from({ length: a.length + v.length - 1 }, (_, k) =>
    a.reduce((sum, value, i) => (k - i >= 0 && k - i < v.length ? sum + value * at(v, k - i) : sum), 0),
  );
  const [shorter, longer] = [Math.min(a.length, v.length), Math.max(a.length, v.length)];
  if (mode === "full") return full;
  if (mode === "valid") return full.slice(shorter - 1, longer);
  const start = Math.floor((shorter - 1) / 2);
  return full.slice(start, start + longer);
}
