/**
 * The discrete Lyapunov equation P = A·P·Aᵀ + Q, the covariance a stationary state settles at, solved by
 * doubling: P = Σ Aʲ·Q·(Aᵀ)ʲ summed in blocks that double each step, which converges whenever every
 * eigenvalue of A lies inside the unit circle. A transition with a root on or outside it never settles and
 * is null.
 */

import type { Matrix } from "./matrix-math";

// Each doubling squares A, so a spectral radius of 1 − 2⁻⁶⁰ still settles well inside this.
const MAX_DOUBLINGS = 200;
// The added block is below this share of the sum: further blocks no longer change it.
const SETTLED_SHARE = Number.EPSILON / 4;

const product = (left: Matrix, right: Matrix): Matrix =>
  left.map((row) => (right[0] ?? []).map((_, j) => row.reduce((sum, value, k) => sum + value * (right[k]?.[j] ?? 0), 0)));

const transposed = (matrix: Matrix): Matrix => (matrix[0] ?? []).map((_, col) => matrix.map((row) => row[col] ?? 0));

const largest = (matrix: Matrix): number => Math.max(0, ...matrix.flat().map(Math.abs));

const added = (left: Matrix, right: Matrix): Matrix => left.map((row, i) => row.map((cell, j) => cell + (right[i]?.[j] ?? 0)));

/** P solving P = A·P·Aᵀ + Q, or null when A does not settle. */
export function discreteLyapunov(a: Matrix, q: Matrix): Matrix | null {
  const state = { power: a, sum: q };
  for (let step = 0; step < MAX_DOUBLINGS; step++) {
    const block = product(product(state.power, state.sum), transposed(state.power));
    if (!block.flat().every(Number.isFinite)) return null;
    state.sum = added(state.sum, block);
    if (largest(block) <= SETTLED_SHARE * largest(state.sum)) return state.sum;
    state.power = product(state.power, state.power);
  }
  return null;
}
