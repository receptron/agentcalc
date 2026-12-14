/**
 * GAUSSNODES' numerics: the nodes and weights of n-point Gauss–Legendre, Gauss–Hermite (weight e^(−x²)) and
 * generalized Gauss–Laguerre (weight x^α·e^(−x)) quadrature (scipy.special.roots_legendre, roots_hermite and
 * roots_genlaguerre). The nodes are the eigenvalues of the family's Jacobi matrix (Golub and Welsch 1969),
 * found one by one by bisection on its Sturm sequence (Wilkinson 1965) and polished by Newton's method on
 * the orthonormal polynomial; each weight is the Christoffel number 1/Σₖ₌₀ⁿ⁻¹ p̂ₖ(xᵢ)² (Szegő 1939, §3.4),
 * with the p̂ₖ rescaled by exact powers of two so that a far node neither overflows nor rounds. Pure.
 */

import { gammaAccurate } from "./gamma-real-math";

export type GaussFamily = "legendre" | "hermite" | "laguerre";

export interface GaussRule {
  nodes: number[];
  weights: number[];
}

export const MAX_NODES = 1000;

/** The monic recurrence pₖ₊₁ = (x − aₖ)pₖ − bₖpₖ₋₁ tabulated up to k = n (b₀ unused), and μ₀ = ∫ w(x) dx. */
interface Recurrence {
  a: number[];
  b: number[];
  roots: number[];
  mu0: number;
}

function recurrenceOf(family: GaussFamily, n: number, alpha: number): Recurrence {
  const ks = Array.from({ length: n + 1 }, (_, k) => k);
  const shape: Record<GaussFamily, { a: (k: number) => number; b: (k: number) => number; mu0: () => number }> = {
    legendre: { a: () => 0, b: (k) => (k * k) / (4 * k * k - 1), mu0: () => 2 },
    hermite: { a: () => 0, b: (k) => k / 2, mu0: () => Math.sqrt(Math.PI) },
    laguerre: { a: (k) => 2 * k + alpha + 1, b: (k) => k * (k + alpha), mu0: () => gammaAccurate(alpha + 1) },
  };
  const { a, b, mu0 } = shape[family];
  const bs = ks.map(b);
  return { a: ks.map(a), b: bs, roots: bs.map(Math.sqrt), mu0: mu0() };
}

const NEWTON_STEPS = 4;
// Bisection stops when the bracket is this fraction of the spectrum wide; Newton's steps finish the node.
const BRACKET = 1e-10;
const TINY = 1e-300;
const RESCALE = 2 ** 300;
const UNSCALE_SQUARE = 2 ** -600;

/** How many eigenvalues of the n×n Jacobi matrix lie below λ (the negative terms of its Sturm sequence). */
function countBelow({ a, b }: Recurrence, n: number, lambda: number): number {
  const state = { q: 1, count: 0 };
  for (let k = 0; k < n; k += 1) {
    const q = (a[k] ?? 0) - lambda - (k === 0 ? 0 : (b[k] ?? 0) / state.q);
    state.q = q === 0 ? -TINY : q;
    if (state.q < 0) state.count += 1;
  }
  return state.count;
}

/** The (index + 1)-th smallest eigenvalue, bracketed by bisection inside [low, high]. */
function eigenvalue(recurrence: Recurrence, n: number, index: number, bounds: [number, number]): number {
  const range = { low: bounds[0], high: bounds[1] };
  const width = BRACKET * (bounds[1] - bounds[0]);
  while (range.high - range.low > width) {
    const middle = (range.low + range.high) / 2;
    if (countBelow(recurrence, n, middle) > index) range.high = middle;
    else range.low = middle;
  }
  return (range.low + range.high) / 2;
}

function gershgorin({ a, roots }: Recurrence, n: number): [number, number] {
  const radius = (k: number): number => (k > 0 ? (roots[k] ?? 0) : 0) + (k + 1 < n ? (roots[k + 1] ?? 0) : 0);
  const ends = Array.from({ length: n }, (_, k) => [(a[k] ?? 0) - radius(k), (a[k] ?? 0) + radius(k)]);
  return [Math.min(...ends.map(([low = 0]) => low)), Math.max(...ends.map(([, high = 0]) => high))];
}

interface Orthonormal {
  value: number;
  slope: number;
  sum: number;
  scale: number;
}

/** p̂ₙ(x), p̂ₙ′(x) and Σₖ₌₀ⁿ⁻¹ p̂ₖ(x)², all divided by RESCALE^scale (the sum by its square). */
function orthonormalAt({ a, roots, mu0 }: Recurrence, n: number, x: number): Orthonormal {
  const state = { previous: 0, current: 1 / Math.sqrt(mu0), previousSlope: 0, slope: 0, sum: 0, scale: 0 };
  for (let k = 0; k < n; k += 1) {
    state.sum += k === 0 ? 1 / mu0 : state.current * state.current;
    const [root, rootNext, shift] = [k === 0 ? 0 : (roots[k] ?? 0), roots[k + 1] ?? 1, x - (a[k] ?? 0)];
    const next = (shift * state.current - root * state.previous) / rootNext;
    const nextSlope = (shift * state.slope + state.current - root * state.previousSlope) / rootNext;
    [state.previous, state.current, state.previousSlope, state.slope] = [state.current, next, state.slope, nextSlope];
    if (Math.abs(state.current) > RESCALE) {
      [state.previous, state.current, state.previousSlope, state.slope] = [state.previous, state.current, state.previousSlope, state.slope].map(
        (v) => v / RESCALE,
      );
      state.sum *= UNSCALE_SQUARE;
      state.scale += 1;
    }
  }
  return { value: state.current, slope: state.slope, sum: state.sum, scale: state.scale };
}

/** One node polished by Newton's method, and its Christoffel weight. */
function polished(recurrence: Recurrence, n: number, start: number): [number, number] {
  const node = { x: start };
  for (let step = 0; step < NEWTON_STEPS; step += 1) {
    const { value, slope } = orthonormalAt(recurrence, n, node.x);
    if (slope !== 0 && Number.isFinite(value / slope)) node.x -= value / slope;
  }
  const { sum, scale } = orthonormalAt(recurrence, n, node.x);
  const weight = Array.from({ length: scale }).reduce<number>((w) => w * UNSCALE_SQUARE, 1 / sum);
  return [node.x, weight];
}

/** The starts with an odd symmetric rule's middle one exactly 0: its weight is even, so that node is 0, and
 *  Newton's step from 0 stays there (an odd orthonormal polynomial is 0 at 0 exactly). */
function centred(family: GaussFamily, starts: readonly number[]): number[] {
  const middle = (starts.length - 1) / 2;
  const symmetric = family !== "laguerre" && Number.isInteger(middle);
  return starts.map((start, index) => (symmetric && index === middle ? 0 : start));
}

/** The n-point rule of `family` (α for Laguerre), nodes ascending; null outside 1 ≤ n ≤ MAX_NODES or α ≤ −1. */
export function gaussRule(family: GaussFamily, n: number, alpha: number): GaussRule | null {
  if (!Number.isInteger(n) || n < 1 || n > MAX_NODES || (family === "laguerre" && !(alpha > -1))) return null;
  const recurrence = recurrenceOf(family, n, alpha);
  if (!Number.isFinite(recurrence.mu0)) return null;
  const bounds = gershgorin(recurrence, n);
  const starts = Array.from({ length: n }, (_, index) => index).reduce<number[]>(
    (found, index) => [...found, eigenvalue(recurrence, n, index, [found.at(-1) ?? bounds[0], bounds[1]])],
    [],
  );
  const pairs = centred(family, starts).map((start) => polished(recurrence, n, start));
  return { nodes: pairs.map(([x]) => x), weights: pairs.map(([, w]) => w) };
}
