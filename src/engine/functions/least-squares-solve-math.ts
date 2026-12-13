/**
 * A minimiser of ‖A·x − y‖ for any finite A and y. Each column of A and y itself are first shifted by powers of two
 * (exact) so their largest entries lie in [1, 2): nothing overflows and the rank test does not depend on scale. A
 * tall or square A is reduced by Householder QR, in time linear in its rows. R is solved by back substitution when its
 * singular values all lie above numpy lstsq's cut-off, max(m, n)·ε of the largest, and otherwise by its SVD with that
 * cut-off; a wide A goes to the SVD directly. Where A is rank deficient the x is the minimum-norm one in the shifted
 * columns' units, one minimiser of several. One step of refinement on the exact residual then recovers what rounding
 * of the reflectors or the shift of y lost. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import { exactResidual } from "./exact-residual-math";
import { qrReduction } from "./factorization-math";
import { euclidean } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { minimumNormSolution } from "./pseudo-inverse-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { singularValueDecomposition } from "./svd-math";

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

/** Whether every singular value of R lies above rcond times the largest. R's diagonal alone can sit well above its
 *  smallest singular value, as for exactly dependent integer columns, so the diagonal is not trusted for this. */
function fullRank(r: Matrix, rcond: number): boolean {
  const svd = singularValueDecomposition(r);
  if (isSpreadsheetErrorValue(svd)) return false;
  const largest = svd.values.reduce((most, value) => Math.max(most, value), 0);
  return svd.values.every((value) => value > rcond * largest);
}

/** The solution for an A and y already shifted into [1, 2). */
function scaledSolution(a: Matrix, y: readonly number[], rcond: number): number[] | SpreadsheetError {
  if (a.length < (a[0]?.length ?? 0)) return minimumNormSolution(a, y, rcond);
  const { r, qty } = qrReduction(a, y);
  return fullRank(r, rcond) ? backSubstituted(r, qty) : minimumNormSolution(r, qty, rcond);
}

/** One solve of A·x ≈ y through the shifted problem, x back in A's units. */
function shiftedSolve(a: Matrix, y: readonly number[], columnShifts: readonly number[], rcond: number): number[] | SpreadsheetError {
  const yShift = scaleExponent(y);
  const shiftedA = a.map((row) => row.map((value, column) => timesPowerOfTwo(value, -(columnShifts[column] ?? 0))));
  const shifted = scaledSolution(
    shiftedA,
    y.map((value) => timesPowerOfTwo(value, -yShift)),
    rcond,
  );
  if (!Array.isArray(shifted)) return shifted;
  // A −0 from a zero y is answered as 0.
  return shifted.map((value, column) => (value === 0 ? 0 : timesPowerOfTwo(value, yShift - (columnShifts[column] ?? 0))));
}

/** x moved by the solution for its exact residual, when that leaves the residual no larger. */
function refined(a: Matrix, y: readonly number[], x: number[], columnShifts: readonly number[], rcond: number): number[] {
  const residual = exactResidual(a, y, x);
  if (residual.every((value) => value === 0)) return x;
  const correction = shiftedSolve(a, residual, columnShifts, rcond);
  if (!Array.isArray(correction)) return x;
  const moved = x.map((value, column) => value + (correction[column] ?? 0));
  const [before, after] = [euclidean(residual), euclidean(exactResidual(a, y, moved))];
  return after <= before ? moved : x;
}

/** The least-squares x for A (one row per observation) and y, one entry per column of A. */
export function leastSquaresSolution(a: Matrix, y: readonly number[]): number[] | SpreadsheetError {
  const width = a[0]?.length ?? 0;
  if (width === 0) return [];
  const columnShifts = Array.from({ length: width }, (_, column) => scaleExponent(a.map((row) => row[column] ?? 0)));
  const rcond = Math.max(a.length, width) * Number.EPSILON;
  const first = shiftedSolve(a, y, columnShifts, rcond);
  return Array.isArray(first) ? refined(a, y, first, columnShifts, rcond) : first;
}
