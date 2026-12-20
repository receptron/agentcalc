/**
 * Whether a matrix of doubles is symmetric and positive semidefinite exactly as stored. Every entry is read bit for bit
 * and the whole matrix scaled by one power of two to whole numbers; symmetric elimination (Bareiss, fraction-free, each
 * pivot a positive diagonal entry) then keeps every Schur complement exact. PSD holds exactly when, once no positive
 * diagonal entry is left, what remains is zero. Pure.
 */

import { dyadicOf } from "./dyadic-sum-math";
import type { Matrix } from "./matrix-math";

/** The matrix times one power of two that makes every entry a whole number, exactly. */
function wholeMatrix(m: Matrix): bigint[][] {
  const entries = m.flat().map(dyadicOf);
  const lowest = Math.min(0, ...entries.filter((entry) => entry.integer !== 0n).map((entry) => entry.power));
  return m.map((row) =>
    row.map((value) => {
      const entry = dyadicOf(value);
      return entry.integer === 0n ? 0n : entry.integer << BigInt(entry.power - lowest);
    }),
  );
}

/** Whether every entry is finite and m[i][j] equals m[j][i]. */
const isExactlySymmetric = (m: Matrix): boolean =>
  m.every((row, i) => row.length === m.length && row.every((value, j) => Number.isFinite(value) && value === m[j]?.[i]));

/** One symmetric Bareiss step on pivot k over the indices left, dividing exactly by the previous pivot. */
function eliminate(a: bigint[][], k: number, left: readonly number[], previous: bigint): void {
  const pivot = a[k]?.[k] ?? 0n;
  const pivotRow = [...(a[k] ?? [])];
  left.forEach((i) => {
    const row = a[i] ?? [];
    const lead = row[k] ?? 0n;
    left.forEach((j) => {
      row[j] = (pivot * (row[j] ?? 0n) - lead * (pivotRow[j] ?? 0n)) / previous;
    });
  });
}

/** Whether `m` is symmetric and positive semidefinite exactly as its doubles are stored. */
export function isExactlySemidefinite(m: Matrix): boolean {
  if (!isExactlySymmetric(m)) return false;
  const a = wholeMatrix(m);
  const state = { left: m.map((_, at) => at), previous: 1n };
  for (;;) {
    const k = state.left.find((at) => (a[at]?.[at] ?? 0n) > 0n);
    if (k === undefined) return state.left.every((i) => state.left.every((j) => (a[i]?.[j] ?? 0n) === 0n));
    state.left = state.left.filter((at) => at !== k);
    eliminate(a, k, state.left, state.previous);
    state.previous = a[k]?.[k] ?? 1n;
  }
}
