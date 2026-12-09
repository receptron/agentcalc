/**
 * MSOLVE, MCHOLESKY and MTRACE over plain numbers, and what the Jacobi methods of eigen-math.ts and
 * svd-math.ts share: symmetry, rotations and the sign given to a vector. numpy.linalg is the reference.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { decompose, isSquare, solve, type Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";

// An entry may differ from its mirror by this share of the largest magnitude and still be read as symmetric,
// so a matrix typed to 15 digits or worked out in another order is still one.
const SYMMETRY_TOLERANCE = 1e-10;
// Components within this share of the largest magnitude tie for the sign rule, so rounding cannot flip it.
const SIGN_TIE_TOLERANCE = 1e-9;

export const largestMagnitude = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

export const transpose = (matrix: Matrix): Matrix => (matrix[0] ?? []).map((_, col) => matrix.map((row) => row[col] ?? 0));

export const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, index) => sum + value * (right[index] ?? 0), 0);

/** The binary exponent of the largest magnitude (0 when all are 0): shifting by its negative brings the
 *  largest entry into [1, 2) exactly, so no product or sum of the entries overflows. */
export function scaleExponent(values: readonly number[]): number {
  const largest = largestMagnitude(values);
  return largest > 0 && Number.isFinite(largest) ? Math.floor(Math.log2(largest)) : 0;
}

/** Each entry times 2^exponent, exact while it stays in the number range. */
export const shiftedMatrix = (matrix: Matrix, exponent: number): Matrix => matrix.map((row) => row.map((value) => timesPowerOfTwo(value, exponent)));

/** The Euclidean length, scaled first so that no square overflows or underflows. */
export function euclidean(values: readonly number[]): number {
  const scale = largestMagnitude(values);
  if (scale === 0 || !Number.isFinite(scale)) return scale;
  return scale * Math.sqrt(values.reduce((sum, value) => sum + (value / scale) ** 2, 0));
}

export const finiteOrNum = <T extends number | Matrix>(answer: T): T | SpreadsheetError =>
  (typeof answer === "number" ? Number.isFinite(answer) : answer.every((row) => row.every(Number.isFinite))) ? answer : NUM_ERROR;

/** The symmetric matrix `matrix` is read as: not square, or an entry further from its mirror than the
 *  tolerance, is #VALUE!; within it, each entry and its mirror are averaged. */
export function symmetricPart(matrix: Matrix): Matrix | SpreadsheetError {
  if (!isSquare(matrix)) return VALUE_ERROR;
  const tolerance = SYMMETRY_TOLERANCE * largestMagnitude(matrix.flat());
  const mirror = (row: number, col: number): number => matrix[col]?.[row] ?? 0;
  const asymmetric = matrix.some((values, row) => values.some((value, col) => !(Math.abs(value - mirror(row, col)) <= tolerance)));
  if (asymmetric) return VALUE_ERROR;
  return matrix.map((values, row) => values.map((value, col) => (value === mirror(row, col) ? value : value / 2 + mirror(row, col) / 2)));
}

/** -1 when the vector's component of largest magnitude (the first of those tying with it) is negative, else 1. */
export function leadingSign(vector: readonly number[]): number {
  const floor = largestMagnitude(vector) * (1 - SIGN_TIE_TOLERANCE);
  const lead = vector.find((value) => Math.abs(value) >= floor) ?? 0;
  return lead < 0 ? -1 : 1;
}

// Adding 0 turns a -0 into 0.
export const timesSign = (value: number, sign: number): number => sign * value + 0;

/** The vector turned so that its component of largest magnitude, the first of those tying with it, is positive. */
export function withLeadingPositive(vector: readonly number[]): number[] {
  const sign = leadingSign(vector);
  return vector.map((value) => timesSign(value, sign));
}

export interface Rotation {
  cos: number;
  sin: number;
}

/** The Jacobi rotation that makes two vectors orthogonal (or zeroes a symmetric pair): `first` and
 *  `second` their squared lengths (diagonal entries), `cross` their product (the off-diagonal entry). */
export function jacobiRotation(first: number, second: number, cross: number): Rotation {
  const theta = (second - first) / (2 * cross);
  const tangent = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.hypot(1, theta));
  const cos = 1 / Math.hypot(1, tangent);
  return { cos, sin: tangent * cos };
}

/** Rotates two vectors in place: x ← cos·x − sin·y, y ← sin·x + cos·y. */
export function rotatePair(x: number[], y: number[], { cos, sin }: Rotation): void {
  x.forEach((xValue, index) => {
    const yValue = y[index] ?? 0;
    x[index] = cos * xValue - sin * yValue;
    y[index] = sin * xValue + cos * yValue;
  });
}

/** Whether an off-diagonal `cross` is large enough beside its diagonal pair, and above `floor` (rounding
 *  of the whole matrix), to rotate away; below the floor its rotations would only shrink it, sweep after
 *  sweep, towards underflow. */
export const needsRotation = (first: number, second: number, cross: number, floor: number): boolean =>
  Math.abs(cross) > Math.max(Number.EPSILON * Math.sqrt(Math.abs(first * second)), floor);

/** ε² times `size`: an entry this far below the matrix is rounding, whatever its neighbours. */
export const roundingFloor = (size: number): number => Number.EPSILON * Number.EPSILON * size;

/** The pairs (p, q), p < q, of `size` indices, row by row: one Jacobi sweep's order. */
export const upperPairs = (size: number): [number, number][] =>
  Array.from({ length: size }, (_, p) => Array.from({ length: size - p - 1 }, (_cell, offset): [number, number] => [p, p + 1 + offset])).flat();

/** Each row of `matrix` times 2 to the minus its exponent in `exponents`. */
const rowsShifted = (matrix: Matrix, exponents: number[]): Matrix =>
  matrix.map((row, index) => row.map((value) => timesPowerOfTwo(value, -(exponents[index] ?? 0))));

/** MSOLVE: the X with A·X = B, B of A's height and any width. A not square or B of another height is
 *  #VALUE!; a singular A (decided as MINVERSE decides it) #NUM!. Each equation (a row of A with the same
 *  row of B) is first shifted by the power of two that brings the row of A's largest entry into [1, 2):
 *  X is unchanged and the shift exact, so entries near the largest number cannot overflow the
 *  elimination, nor rows far apart in size underflow one another. Only an entry more than 2^1074 below
 *  its own row's largest is lost (below that row's rounding); a matrix singular after that is #NUM!. */
export function solveSystem(a: Matrix, b: Matrix): Matrix | SpreadsheetError {
  if (!isSquare(a) || b.length !== a.length) return VALUE_ERROR;
  const exponents = a.map(scaleExponent);
  const decomposition = decompose(rowsShifted(a, exponents));
  if (!decomposition) return NUM_ERROR;
  return finiteOrNum(transpose(transpose(rowsShifted(b, exponents)).map((rightSide) => solve(decomposition, rightSide))));
}

/** Fills column `j` of the Cholesky factor; false when its pivot is not positive. */
function choleskyColumn(a: Matrix, lower: Matrix, j: number): boolean {
  const rowJ = lower[j] ?? [];
  const prefix = (row: number[]): number[] => row.slice(0, j);
  const pivot = (a[j]?.[j] ?? 0) - dot(prefix(rowJ), prefix(rowJ));
  if (!(pivot > 0)) return false;
  const diagonal = Math.sqrt(pivot);
  rowJ[j] = diagonal;
  lower.slice(j + 1).forEach((row, offset) => {
    row[j] = ((a[j + 1 + offset]?.[j] ?? 0) - dot(prefix(row), prefix(rowJ))) / diagonal;
  });
  return true;
}

/** MCHOLESKY: the lower-triangular L with L·Lᵀ = A. Not symmetric is #VALUE!; not positive definite
 *  (a pivot at or below 0, as LAPACK's potrf decides) #NUM!. */
export function cholesky(matrix: Matrix): Matrix | SpreadsheetError {
  const a = symmetricPart(matrix);
  if (isSpreadsheetErrorValue(a)) return a;
  const lower = a.map((row) => row.map(() => 0));
  const definite = a.every((_, j) => choleskyColumn(a, lower, j));
  return definite ? finiteOrNum(lower) : NUM_ERROR;
}

/** MTRACE: the sum of a square matrix's diagonal; one that is not square is #VALUE!. */
export const trace = (matrix: Matrix): number | SpreadsheetError =>
  isSquare(matrix) ? finiteOrNum(matrix.reduce((sum, row, index) => sum + (row[index] ?? 0), 0)) : VALUE_ERROR;
