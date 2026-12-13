/**
 * min ‖A·x − y‖, the minimum-norm x when A is rank deficient, for any finite A and y. Each column of A and y itself
 * are first shifted by powers of two (exact) so their largest entries lie in [1, 2): nothing overflows and the rank
 * test does not depend on scale. A tall or square A is reduced by Householder QR, in time linear in its rows; a
 * full-rank R is then solved by back substitution and a rank-deficient one by its SVD. A wide A goes to the SVD
 * directly. The rank cut-off is numpy lstsq's, max(m, n)·ε, tested first on R's diagonal: R's smallest singular value
 * can lie a little below its smallest diagonal entry, so right at the cut-off a direction numpy drops can be kept. Pure.
 */

import type { SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import { qrReduction } from "./factorization-math";
import type { Matrix } from "./matrix-math";
import { minimumNormSolution } from "./pseudo-inverse-math";
import { timesPowerOfTwo } from "./scaledNumber";

/** x with R·x = c for an upper-triangular R whose diagonal has no zero. */
function backSubstituted(r: Matrix, c: readonly number[]): number[] {
  const x = c.map(() => 0);
  c.forEach((_, offset) => {
    const row = c.length - 1 - offset;
    const known = x.reduce((sum, value, column) => (column > row ? sum + (r[row]?.[column] ?? 0) * value : sum), 0);
    x[row] = ((c[row] ?? 0) - known) / (r[row]?.[row] ?? 1);
  });
  return x;
}

/** The solution for an A and y already shifted into [1, 2). */
function scaledSolution(a: Matrix, y: readonly number[], rcond: number): number[] | SpreadsheetError {
  if (a.length < (a[0]?.length ?? 0)) return minimumNormSolution(a, y, rcond);
  const { r, qty } = qrReduction(a, y);
  const diagonal = r.map((row, at) => Math.abs(row[at] ?? 0));
  const largest = diagonal.reduce((most, value) => Math.max(most, value), 0);
  return diagonal.every((value) => value > rcond * largest) ? backSubstituted(r, qty) : minimumNormSolution(r, qty, rcond);
}

/** The least-squares x for A (one row per observation) and y, one entry per column of A. */
export function leastSquaresSolution(a: Matrix, y: readonly number[]): number[] | SpreadsheetError {
  const width = a[0]?.length ?? 0;
  if (width === 0) return [];
  const columnShifts = Array.from({ length: width }, (_, column) => scaleExponent(a.map((row) => row[column] ?? 0)));
  const yShift = scaleExponent(y);
  const shiftedA = a.map((row) => row.map((value, column) => timesPowerOfTwo(value, -(columnShifts[column] ?? 0))));
  const shifted = scaledSolution(
    shiftedA,
    y.map((value) => timesPowerOfTwo(value, -yShift)),
    Math.max(a.length, width) * Number.EPSILON,
  );
  if (!Array.isArray(shifted)) return shifted;
  // A −0 from a zero y is answered as 0.
  return shifted.map((value, column) => (value === 0 ? 0 : timesPowerOfTwo(value, yShift - (columnShifts[column] ?? 0))));
}
