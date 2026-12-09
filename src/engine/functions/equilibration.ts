/**
 * The power-of-two equilibration that MINVERSE, MDETERM and MSOLVE eliminate on, A' = R·A·C: each row
 * shifted by the power of two that brings its largest magnitude into [1, 2), and, only when that would
 * carry a nonzero entry below the smallest normal number, each column shifted up by its largest entry's
 * exponent relative to its row (worked on exponents, so no step underflows). Shifts by powers of two are
 * exact and row shifts leave scaled partial pivoting's choice of rows unchanged, so on a matrix needing
 * no column shift the elimination is the same, digit for digit, as on the matrix itself; but no entry
 * near the largest number can overflow it, nor rows far apart in size underflow one another. Pure.
 */

import type { Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";

// Below 2^-1022 a number is subnormal: it keeps fewer digits, and below 2^-1074 none.
const SMALLEST_NORMAL_EXPONENT = -1022;
// At 2^1024 a number is infinite.
const LARGEST_EXPONENT = 1023;

export interface Equilibrated {
  /** R·A·C. */
  matrix: Matrix;
  /** Row i of A' is row i of A times 2^-rowExponents[i]. */
  rowExponents: number[];
  /** Column j of A' is column j of A times 2^-columnExponents[j]. */
  columnExponents: number[];
}

export const largestMagnitude = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

/** The binary exponent of the largest magnitude (0 when all are 0): shifting by its negative brings the
 *  largest entry into [1, 2) exactly, so no product or sum of the entries overflows. */
export function scaleExponent(values: readonly number[]): number {
  const largest = largestMagnitude(values);
  return largest > 0 && Number.isFinite(largest) ? Math.floor(Math.log2(largest)) : 0;
}

/** Half the exponent scaleExponent gives, rounded down: shifting by 4 to its negative is exact and brings
 *  the largest entry into [1, 4), and a square root of the shifted values is the root shifted by 2^-half. */
export const halfScaleExponent = (values: readonly number[]): number => Math.floor(scaleExponent(values) / 2);

/** Entry (i, j) of `matrix` times 2^-(rowExponents[i] + columnExponents[j]). */
const shifted = (matrix: Matrix, rowExponents: readonly number[], columnExponents: readonly number[]): Matrix =>
  matrix.map((row, i) => row.map((value, j) => timesPowerOfTwo(value, -((rowExponents[i] ?? 0) + (columnExponents[j] ?? 0)))));

const binaryExponent = (value: number): number => Math.floor(Math.log2(Math.abs(value)));

/** Each nonzero entry's binary exponent less its row's; null for a 0. */
const exponentsBelowRow = (matrix: Matrix, rowExponents: readonly number[]): (number | null)[][] =>
  matrix.map((row, index) => row.map((value) => (value === 0 ? null : binaryExponent(value) - (rowExponents[index] ?? 0))));

/** Whether some nonzero entry, shifted with its row, would fall below the smallest normal number. */
const rowShiftLosesDigits = (relative: (number | null)[][]): boolean =>
  relative.some((row) => row.some((exponent) => exponent !== null && exponent < SMALLEST_NORMAL_EXPONENT));

/** Each column's nonzero entries' exponents relative to their rows. */
const columnsOfExponents = (relative: (number | null)[][]): number[][] =>
  (relative[0] ?? []).map((_, col) => relative.map((row) => row[col] ?? null).filter((exponent) => exponent !== null));

/** Each column's largest exponent relative to its row (0 for a column of zeros): shifting the column by it
 *  brings its relatively largest entry up to its row's size, worked on exponents so no step underflows. */
const columnExponentsOf = (relative: (number | null)[][]): number[] =>
  columnsOfExponents(relative).map((exponents) => (exponents.length === 0 ? 0 : Math.max(...exponents)));

/** 0 while every exponent is a normal number's; else the middle of their span, so the column is centred on 1. */
function centringExponent(exponents: readonly number[]): number {
  if (exponents.length === 0) return 0;
  const [low, high] = [Math.min(...exponents), Math.max(...exponents)];
  return low >= SMALLEST_NORMAL_EXPONENT && high <= LARGEST_EXPONENT ? 0 : Math.floor((low + high) / 2);
}

export function equilibrated(matrix: Matrix): Equilibrated {
  const rowExponents = matrix.map(scaleExponent);
  const relative = exponentsBelowRow(matrix, rowExponents);
  const columnExponents = rowShiftLosesDigits(relative) ? columnExponentsOf(relative) : (matrix[0] ?? []).map(() => 0);
  return { matrix: shifted(matrix, rowExponents, columnExponents), rowExponents, columnExponents };
}

/** A⁻¹ = C·A'⁻¹·R: the power of two that turns entry (row, col) of A'⁻¹ into A⁻¹'s. */
export const inverseShift = ({ rowExponents, columnExponents }: Equilibrated, row: number, col: number): number =>
  -((columnExponents[row] ?? 0) + (rowExponents[col] ?? 0));

/** det A = det A' · 2^(Σ row exponents + Σ column exponents). */
export const determinantShift = ({ rowExponents, columnExponents }: Equilibrated): number =>
  [...rowExponents, ...columnExponents].reduce((sum, exponent) => sum + exponent, 0);

export interface BalancedRightSide {
  /** R·B·T. */
  matrix: Matrix;
  /** Column j of R·B·T is column j of R·B times 2^-columnExponents[j]. */
  columnExponents: number[];
}

/** MSOLVE's B with each row shifted as A's (R·B), and a column of that past the range of a number centred
 *  on 1 (T), worked on exponents so a B far smaller or larger than A does not underflow or overflow. */
export function balancedRightSide(b: Matrix, rowExponents: readonly number[]): BalancedRightSide {
  const columnExponents = columnsOfExponents(exponentsBelowRow(b, rowExponents)).map(centringExponent);
  return { matrix: shifted(b, rowExponents, columnExponents), columnExponents };
}

/** A·X = B as A'·Y = R·B·T with X = C·Y·T⁻¹: the power of two that turns entry (row, col) of Y into X's. */
export const solutionShift = (balanced: Equilibrated, rightSide: BalancedRightSide, row: number, col: number): number =>
  (rightSide.columnExponents[col] ?? 0) - (balanced.columnExponents[row] ?? 0);
