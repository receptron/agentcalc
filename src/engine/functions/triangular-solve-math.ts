/**
 * Solves with a lower-triangular L (rows of a square matrix, zeros above the diagonal ignored): L·z = b by
 * forward substitution and Lᵀ·x = z by back substitution, the two halves of scipy's cho_solve. Pure.
 */

import type { Matrix } from "./matrix-math";

/** z with L·z = b, row by row from the top: row i meets the i values of z found so far. */
export function forwardSubstituted(lower: Matrix, b: readonly number[]): number[] {
  const z: number[] = [];
  lower.forEach((row, i) => {
    const known = z.reduce((sum, value, j) => sum + (row[j] ?? 0) * value, 0);
    z.push(((b[i] ?? 0) - known) / (row[i] ?? 0));
  });
  return z;
}

/** x with Lᵀ·x = z, from the bottom: column i of L below the diagonal is row i of Lᵀ beyond it. */
export function backSubstituted(lower: Matrix, z: readonly number[]): number[] {
  const x = z.map(() => 0);
  lower.forEach((_, offset) => {
    const i = lower.length - 1 - offset;
    const known = lower.slice(i + 1).reduce((sum, row, k) => sum + (row[i] ?? 0) * (x[i + 1 + k] ?? 0), 0);
    x[i] = ((z[i] ?? 0) - known) / (lower[i]?.[i] ?? 0);
  });
  return x;
}

/** x with L·Lᵀ·x = b. */
export const choleskySolved = (lower: Matrix, b: readonly number[]): number[] => backSubstituted(lower, forwardSubstituted(lower, b));
