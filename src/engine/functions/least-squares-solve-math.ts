/**
 * A minimiser of ‖A·x − y‖ for any finite A and y. Each column of A and y itself are first shifted by powers of two
 * (exact), the columns so their largest entries lie in [1, 2) and y only as far as it must to stay in range: nothing
 * overflows, entries far below y's largest keep their digits, and the rank test does not depend on scale. A
 * tall or square A is reduced by Householder QR, in time linear in its rows. R is solved by back substitution when its
 * singular values all lie above numpy lstsq's cut-off, max(m, n)·ε of the largest, and otherwise by its SVD with that
 * cut-off; a wide A goes to the SVD directly. Where A is rank deficient the x is the minimum-norm one in the shifted
 * columns' units, one minimiser of several. Refinement on the exact residual, while it lowers the residual, then
 * recovers what rounding of the reflectors or of y lost. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import { exactResidual, lowersResidual } from "./exact-residual-math";
import { qrReduction } from "./factorization-math";
import type { Matrix } from "./matrix-math";
import { minimumNormSolution } from "./pseudo-inverse-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { singularValueDecomposition } from "./svd-math";

// Refinement steps at most: each gains about the digits rounding lost, so a few reach the exact residual's accuracy.
const REFINEMENT_STEPS = 4;
// The largest target exponent solved without a shift: columns lie in [1, 2), so sums of y's terms stay far from overflow.
const TARGET_RANGE = 450;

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

/** Rows in order of their largest entry, largest first (Powell and Reid's row pivoting). A reflector built from a
 *  column whose large entry comes late subtracts a multiple of y's early entries from its late ones, and a small entry
 *  of y beside a large one is lost; ordered rows reflect the large entries first. The least-squares x is unchanged. */
function rowOrder(a: Matrix): number[] {
  const sizes = a.map((row) => row.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0));
  return sizes.map((_, at) => at).sort((left, right) => (sizes[right] ?? 0) - (sizes[left] ?? 0) || left - right);
}

/** The solution for an A and y already shifted into [1, 2). */
function scaledSolution(a: Matrix, y: readonly number[], rcond: number): number[] | SpreadsheetError {
  if (a.length < (a[0]?.length ?? 0)) return minimumNormSolution(a, y, rcond);
  const order = rowOrder(a);
  const { r, qty } = qrReduction(
    order.map((at) => a[at] ?? []),
    order.map((at) => y[at] ?? 0),
  );
  return fullRank(r, rcond) ? backSubstituted(r, qty) : minimumNormSolution(r, qty, rcond);
}

/** A, how its columns are shifted, and the rank cut-off: what every solve of one system shares. */
interface ShiftedSystem {
  a: Matrix;
  columnShifts: number[];
  rcond: number;
}

/** The exact residual y − A·x of the system as the caller states it, for a candidate x. */
export type ResidualOf = (x: readonly number[]) => number[];

/** y's shift: none while its largest entry lies within 2^±TARGET_RANGE, else to the nearer end of that range. Shifting
 *  only that far, as LAPACK's gelsd scales b, keeps entries far below the largest from underflowing. */
function targetShift(y: readonly number[]): number {
  const exponent = scaleExponent(y);
  return exponent > TARGET_RANGE ? exponent - TARGET_RANGE : exponent < -TARGET_RANGE ? exponent + TARGET_RANGE : 0;
}

/** One solve of A·x ≈ y through the shifted problem, x back in A's units. */
function shiftedSolve({ a, columnShifts, rcond }: ShiftedSystem, y: readonly number[]): number[] | SpreadsheetError {
  const yShift = targetShift(y);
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

interface Refinement {
  x: number[];
  residual: number[];
  settled: boolean;
}

/** One step: x moved by the solution for its exact residual, kept only when that lowers the residual by more than
 *  rounding, judged on the exact change so that a gain hidden under a large unrelated residual still counts. */
function refinedOnce(system: ShiftedSystem, residualOf: ResidualOf, step: Refinement): Refinement {
  if (step.settled || step.residual.every((value) => value === 0)) return { ...step, settled: true };
  const correction = shiftedSolve(system, step.residual);
  if (!Array.isArray(correction)) return { ...step, settled: true };
  const x = step.x.map((value, column) => value + (correction[column] ?? 0));
  return lowersResidual(system.a, step.residual, step.x, x) ? { x, residual: residualOf(x), settled: false } : { ...step, settled: true };
}

/** The least-squares x for A (one row per observation) and y, one entry per column of A. `residualOf` gives the exact
 *  residual of the system the caller means, when y is itself a rounded value of it; refinement works against that. */
export function leastSquaresSolution(a: Matrix, y: readonly number[], residualOf: ResidualOf = (x) => exactResidual(a, y, x)): number[] | SpreadsheetError {
  const width = a[0]?.length ?? 0;
  if (width === 0) return [];
  const system = {
    a,
    columnShifts: Array.from({ length: width }, (_, column) => scaleExponent(a.map((row) => row[column] ?? 0))),
    rcond: Math.max(a.length, width) * Number.EPSILON,
  };
  const first = shiftedSolve(system, y);
  if (!Array.isArray(first)) return first;
  const steps = Array.from({ length: REFINEMENT_STEPS });
  return steps.reduce<Refinement>((step) => refinedOnce(system, residualOf, step), { x: first, residual: residualOf(first), settled: false }).x;
}
