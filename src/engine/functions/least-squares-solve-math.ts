/**
 * A minimiser of ‖A·x − y‖ for any finite A and y. Each column of A and y itself are first shifted by powers of two
 * (exact), the columns so their largest entries lie in [1, 2) and y only as far as it must to stay in range: nothing
 * overflows, entries far below y's largest keep their digits, and the rank test does not depend on scale. A
 * tall or square A is reduced by Householder QR, in time linear in its rows. R is solved by back substitution when its
 * singular values all lie above numpy lstsq's cut-off, max(m, n)·ε of the largest, and otherwise by its SVD with that
 * cut-off; a wide A goes to the SVD directly. Where A is rank deficient the x is the minimum-norm one in the shifted
 * columns' units, one minimiser of several. Refinement on the exact residual, while it lowers the residual, then
 * recovers what rounding of the reflectors or of y lost: for a tall A of full rank through the seminormal equations
 * with Aᵀ·r worked exactly, since a reflector's floating-point sum can drop many small terms beside large ones. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import { exactDot, exactResidual } from "./exact-residual-math";
import { lowersResidual } from "./residual-change-math";
import { qrReduction, qrWithProduct } from "./factorization-math";
import { transpose } from "./linear-algebra-math";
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

/** y with Rᵀ·y = c for an upper-triangular R whose diagonal has no zero. */
function forwardSubstituted(r: Matrix, c: readonly number[]): number[] {
  const y = c.map(() => 0);
  c.forEach((_, row) => {
    const known = y.reduce((sum, value, column) => (column < row ? sum + (r[column]?.[row] ?? 0) * value : sum), 0);
    y[row] = ((c[row] ?? 0) - known) / (r[row]?.[row] ?? 1);
  });
  return y;
}

/** Whether every singular value of R lies above rcond times the largest. R's diagonal alone can sit well above its
 *  smallest singular value, as for exactly dependent integer columns, so the diagonal is not trusted for this. */
function fullRank(r: Matrix, rcond: number): boolean {
  const svd = singularValueDecomposition(r);
  if (isSpreadsheetErrorValue(svd)) return false;
  const largest = svd.values.reduce((most, value) => Math.max(most, value), 0);
  return svd.values.every((value) => value > rcond * largest);
}

/** The minimum-norm x for a wide A: with Aᵀ = Q·R, x = Q·z for the minimum-norm z with Rᵀ·z = y, since ‖Q·z‖ = ‖z‖.
 *  Only the small Rᵀ goes to the SVD, so a long row costs time linear in its length, not cubic. */
function wideSolution(a: Matrix, y: readonly number[], rcond: number): number[] | SpreadsheetError {
  const { r, timesQ } = qrWithProduct(transpose(a));
  const z = minimumNormSolution(transpose(r), y, rcond);
  return Array.isArray(z) ? timesQ(z) : z;
}

/** The solution for an A and y already shifted into [1, 2). */
function scaledSolution(a: Matrix, y: readonly number[], rcond: number): number[] | SpreadsheetError {
  if (a.length < (a[0]?.length ?? 0)) return wideSolution(a, y, rcond);
  const { r, qty } = qrReduction(a, y);
  return fullRank(r, rcond) ? backSubstituted(r, qty) : minimumNormSolution(r, qty, rcond);
}

/** A tall A's columns shifted into [1, 2), its R, and whether R lies above the rank cut-off. */
interface SeminormalFactor {
  shiftedA: Matrix;
  r: Matrix;
  fullRank: boolean;
}

/** A, how its columns are shifted, and the rank cut-off: what every solve of one system shares. For a tall A, also
 *  its factor for refinement through the seminormal equations. */
interface ShiftedSystem {
  a: Matrix;
  columnShifts: number[];
  rcond: number;
  seminormal?: SeminormalFactor;
}

/** A's columns shifted into [1, 2) and its R, when A is tall; undefined for a wide A. */
function seminormalFactor(a: Matrix, columnShifts: readonly number[], rcond: number): SeminormalFactor | undefined {
  if (a.length < (a[0]?.length ?? 0)) return undefined;
  const shiftedA = a.map((row) => row.map((value, column) => timesPowerOfTwo(value, -(columnShifts[column] ?? 0))));
  const { r } = qrReduction(shiftedA, []);
  return { shiftedA, r, fullRank: fullRank(r, rcond) };
}

/** d = R⁺·z for the minimum-norm z with Rᵀ·z = g, which is A⁺·r when g = Aᵀ·r and A = Q·R: by substitution when R is
 *  of full rank, else by its SVD with the rank cut-off, so a dropped direction stays dropped. */
function seminormalStep({ r, fullRank: isFullRank }: SeminormalFactor, gradient: number[], rcond: number): number[] | undefined {
  if (isFullRank) return backSubstituted(r, forwardSubstituted(r, gradient));
  const z = minimumNormSolution(transpose(r), gradient, rcond);
  if (!Array.isArray(z)) return undefined;
  const d = minimumNormSolution(r, z, rcond);
  return Array.isArray(d) ? d : undefined;
}

/** The correction for a residual from Rᵀ·R·d = Aᵀ·residual, Aᵀ·residual worked exactly (Björck's corrected seminormal
 *  equations). Q·ᵀ applied to the residual sums each reflector's projection in floating point, which can lose many
 *  small terms beside a large one; the exact Aᵀ·residual cannot. Undefined for a wide A. */
function seminormalCorrection({ seminormal, columnShifts, rcond }: ShiftedSystem, residual: readonly number[]): number[] | undefined {
  if (seminormal === undefined) return undefined;
  const { shiftedA } = seminormal;
  const shift = targetShift(residual);
  const target = residual.map((value) => timesPowerOfTwo(value, -shift));
  const gradient = columnShifts.map((_, column) =>
    exactDot(
      shiftedA.map((row) => row[column] ?? 0),
      target,
    ),
  );
  const d = seminormalStep(seminormal, gradient, rcond);
  return d?.map((value, column) => (value === 0 ? 0 : timesPowerOfTwo(value, shift - (columnShifts[column] ?? 0))));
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

/** x moved by `correction`, when that lowers the residual by more than rounding, judged on the exact change so that a
 *  gain hidden under a large unrelated residual still counts; undefined otherwise. */
function corrected(system: ShiftedSystem, step: Refinement, correction: number[] | SpreadsheetError | undefined): number[] | undefined {
  if (!Array.isArray(correction)) return undefined;
  const x = step.x.map((value, column) => value + (correction[column] ?? 0));
  return lowersResidual(system.a, step.residual, step.x, x) ? x : undefined;
}

/** One step: x moved by a solution for its exact residual, from the seminormal equations first, else from the QR. */
function refinedOnce(system: ShiftedSystem, residualOf: ResidualOf, step: Refinement): Refinement {
  if (step.settled || step.residual.every((value) => value === 0)) return { ...step, settled: true };
  const x = corrected(system, step, seminormalCorrection(system, step.residual)) ?? corrected(system, step, shiftedSolve(system, step.residual));
  return x === undefined ? { ...step, settled: true } : { x, residual: residualOf(x), settled: false };
}

/** The least-squares x for A (one row per observation) and y, one entry per column of A. `residualOf` gives the exact
 *  residual of the system the caller means, when y is itself a rounded value of it; refinement works against that. */
export function leastSquaresSolution(a: Matrix, y: readonly number[], residualOf: ResidualOf = (x) => exactResidual(a, y, x)): number[] | SpreadsheetError {
  const width = a[0]?.length ?? 0;
  if (width === 0) return [];
  const columnShifts = Array.from({ length: width }, (_, column) => scaleExponent(a.map((row) => row[column] ?? 0)));
  const rcond = Math.max(a.length, width) * Number.EPSILON;
  const system = { a, columnShifts, rcond, seminormal: seminormalFactor(a, columnShifts, rcond) };
  const first = shiftedSolve(system, y);
  if (!Array.isArray(first)) return first;
  const steps = Array.from({ length: REFINEMENT_STEPS });
  return steps.reduce<Refinement>((step) => refinedOnce(system, residualOf, step), { x: first, residual: residualOf(first), settled: false }).x;
}
