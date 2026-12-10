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
const factorial = (n: number): number => Array.from({ length: n }, (_, index) => index + 1).reduce((product, value) => product * value, 1);

/** Gram-Schmidt passes per row: the second removes what rounding left of the earlier directions. */
const ORTHOGONALISING_PASSES = 2;

interface RowFactors {
  /** Orthonormal rows spanning the power rows. */
  q: number[][];
  /** row k = Σ r[i][k]·q[i] over i ≤ k. */
  r: number[][];
}

/** Modified Gram-Schmidt over the rows, twice per row, keeping the triangle that rebuilds them. */
function orthonormalRows(rows: readonly number[][]): RowFactors {
  const factors: RowFactors = { q: [], r: rows.map(() => rows.map(() => 0)) };
  rows.forEach((row, k) => {
    const v = [...row];
    Array.from({ length: ORTHOGONALISING_PASSES }).forEach(() =>
      factors.q.forEach((basis, i) => {
        const share = dot(basis, v);
        (factors.r[i] ?? [])[k] = at(factors.r[i] ?? [], k) + share;
        basis.forEach((value, j) => (v[j] = at(v, j) - share * value));
      }),
    );
    const norm = Math.sqrt(dot(v, v));
    (factors.r[k] ?? [])[k] = norm;
    factors.q.push(v.map((value) => value / norm));
  });
  return factors;
}

/** z with Rᵀz = b, R upper triangular (forward substitution). */
function solveTransposed(r: readonly number[][], b: readonly number[]): number[] {
  const z: number[] = [];
  b.forEach((value, k) => {
    const known = z.reduce((sum, each, i) => sum + at(r[i] ?? [], k) * each, 0);
    z.push((value - known) / at(r[k] ?? [], k));
  });
  return z;
}

/**
 * scipy's savgol_coeffs(window, order, deriv, delta, pos, use="dot"): the least-squares polynomial's
 * deriv-th derivative at pos as weights on the window's values, the minimum-norm solution as lstsq
 * finds it. The positions are scaled to [-1, 1], which leaves that solution as it is.
 */
export function savgolCoefficients(window: number, order: number, deriv: number, delta: number, pos: number): number[] {
  if (deriv > order) return Array.from({ length: window }, () => 0);
  const scale = Math.max(pos, window - 1 - pos, 1);
  const positions = Array.from({ length: window }, (_, j) => (j - pos) / scale);
  const rows = Array.from({ length: order + 1 }, (_, k) => positions.map((t) => t ** k));
  const { q, r } = orthonormalRows(rows);
  const target = rows.map((_, k) => (k === deriv ? factorial(deriv) / (delta ** deriv * scale ** deriv) : 0));
  const z = solveTransposed(r, target);
  return positions.map((_, j) => z.reduce((sum, each, k) => sum + each * at(q[k] ?? [], j), 0));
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
