/**
 * MMULT, MINVERSE, MDETERM, MUNIT, FREQUENCY and SUMPRODUCT over plain numbers. The inverse and the determinant
 * come from one LU decomposition with scaled partial pivoting (as LibreOffice computes them) of the
 * matrix equilibrated by powers of two (equilibration.ts); a matrix is singular when a pivot is exactly 0,
 * and for the worksheet functions also where numpy's getrf reaches an exact 0 pivot (getrfVerdict.ts).
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { determinantShift, equilibrated, inverseShift } from "./equilibration";
import { getrfReachesZeroPivot } from "./getrfVerdict";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

export type Matrix = number[][];

/** The answer, or #NUM! when a number of it is past the largest number. */
export const finiteOrNum = <T extends number | Matrix>(answer: T): T | SpreadsheetError =>
  (typeof answer === "number" ? Number.isFinite(answer) : answer.every((row) => row.every(Number.isFinite))) ? answer : NUM_ERROR;

export const isSquare = (matrix: Matrix): boolean => matrix.length > 0 && matrix.every((row) => row.length === matrix.length);

/** MMULT: rows of `left` times columns of `right`; `left`'s width must be `right`'s height. */
export function multiply(left: Matrix, right: Matrix): Matrix | SpreadsheetError {
  const inner = left[0]?.length ?? 0;
  if (inner === 0 || inner !== right.length) return VALUE_ERROR;
  const width = right[0]?.length ?? 0;
  return left.map((row) => Array.from({ length: width }, (_, col) => row.reduce((sum, value, k) => sum + value * (right[k]?.[col] ?? 0), 0)));
}

export const identity = (size: number): Matrix => Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_cell, col) => (row === col ? 1 : 0)));

export interface Decomposition {
  /** L below the diagonal (its unit diagonal left out) and U on and above it, in one matrix. */
  lu: Matrix;
  /** The original row each row of `lu` came from. */
  rows: number[];
  /** +1 or -1: the sign the row exchanges give the determinant. */
  sign: number;
}

/** The row with the largest scaled entry in column `k` from row `k` down, or -1 when they are all 0. */
function pivotRow(lu: Matrix, scales: number[], k: number): number {
  const candidates = lu.slice(k).map((row, offset) => ({ row: k + offset, size: (scales[k + offset] ?? 0) * Math.abs(row[k] ?? 0) }));
  const best = candidates.reduce((largest, candidate) => (candidate.size > largest.size ? candidate : largest), { row: -1, size: 0 });
  return best.row;
}

function swap<T>(items: T[], first: number, second: number): void {
  const held = items[first];
  const other = items[second];
  if (held === undefined || other === undefined) return;
  items[first] = other;
  items[second] = held;
}

/** The LU decomposition of a square matrix, or null when it is singular. */
export function decompose(matrix: Matrix): Decomposition | null {
  const lu = matrix.map((row) => [...row]);
  // A row of zeros has an infinite scale, and then no pivot: it is found singular below.
  const scales = lu.map((row) => 1 / row.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0));
  const rows = lu.map((_, index) => index);
  const state = { sign: 1, singular: false };
  lu.forEach((_, k) => {
    if (state.singular) return;
    const pivot = pivotRow(lu, scales, k);
    if (pivot === -1) {
      state.singular = true;
      return;
    }
    if (pivot !== k) {
      [lu, scales, rows].forEach((items: unknown[]) => swap(items, k, pivot));
      state.sign = -state.sign;
    }
    const pivotValue = lu[k]?.[k] ?? 0;
    lu.slice(k + 1).forEach((row) => {
      const factor = (row[k] ?? 0) / pivotValue;
      row[k] = factor;
      row.forEach((value, col) => {
        if (col > k) row[col] = value - factor * (lu[k]?.[col] ?? 0);
      });
    });
  });
  return state.singular ? null : { lu, rows, sign: state.sign };
}

/** When a matrix is singular: its own elimination reaches an exact 0 pivot, or, with `numpyVerdict`, getrf's does too. */
export interface SingularRule {
  readonly numpyVerdict: boolean;
}

/** The worksheet functions refuse a matrix numpy refuses: its elimination can leave a rounding residual where getrf cancels to 0. */
export const NUMPY_VERDICT: SingularRule = { numpyVerdict: true };
export const OWN_VERDICT: SingularRule = { numpyVerdict: false };

/** Whether `rule` refuses a square `matrix` as numpy does, judged on the matrix as written. */
export const refusedAsNumpy = (matrix: Matrix, rule: SingularRule): boolean => rule.numpyVerdict && isSquare(matrix) && getrfReachesZeroPivot(matrix);

/** Whether MINVERSE refuses a square matrix as singular, whatever its inverse's size: getrf's elimination or the
 *  equilibrated one meets an exact 0 pivot. */
export const isSingularAsMinverse = (matrix: Matrix): boolean => refusedAsNumpy(matrix, NUMPY_VERDICT) || decompose(equilibrated(matrix).matrix) === null;

/** The x with A·x = b, from A's decomposition. */
export function solve({ lu, rows }: Decomposition, b: number[]): number[] {
  const n = lu.length;
  const forward = rows.map((source) => b[source] ?? 0);
  forward.forEach((_, i) => {
    forward[i] = (forward[i] ?? 0) - (lu[i] ?? []).slice(0, i).reduce((sum, value, j) => sum + value * (forward[j] ?? 0), 0);
  });
  const x = Array.from({ length: n }, () => 0);
  Array.from({ length: n }, (_, offset) => n - 1 - offset).forEach((i) => {
    const row = lu[i] ?? [];
    const above = row.slice(i + 1).reduce((sum, value, offset) => sum + value * (x[i + 1 + offset] ?? 0), 0);
    x[i] = ((forward[i] ?? 0) - above) / (row[i] ?? 1);
  });
  return x;
}

/** MINVERSE: a square matrix's inverse; one that is not square is #VALUE!, a singular one #NUM!, and one
 *  with an entry past the largest number #NUM!. Worked on the equilibrated matrix and shifted back. */
export function inverse(matrix: Matrix, rule: SingularRule = OWN_VERDICT): Matrix | SpreadsheetError {
  if (!isSquare(matrix)) return VALUE_ERROR;
  if (refusedAsNumpy(matrix, rule)) return NUM_ERROR;
  const balanced = equilibrated(matrix);
  const decomposition = decompose(balanced.matrix);
  if (!decomposition) return NUM_ERROR;
  const columns = identity(matrix.length).map((unit) => solve(decomposition, unit));
  return finiteOrNum(matrix.map((_, row) => columns.map((column, col) => timesPowerOfTwo(column[row] ?? 0, inverseShift(balanced, row, col)))));
}

/** `product` times `factor`, its mantissa brought back into [1, 2) so the next factor cannot overflow or underflow it. */
function timesScaled(product: ScaledNumber, factor: number): ScaledNumber {
  const mantissa = product.mantissa * factor;
  if (mantissa === 0 || !Number.isFinite(mantissa)) return { mantissa, exponent: product.exponent };
  const shift = Math.floor(Math.log2(Math.abs(mantissa)));
  return { mantissa: timesPowerOfTwo(mantissa, -shift), exponent: product.exponent + shift };
}

/** The product of U's diagonal and the sign, its exponent carried apart. */
const diagonalProduct = ({ lu, sign }: Decomposition): ScaledNumber =>
  lu.reduce<ScaledNumber>((product, row, index) => timesScaled(product, row[index] ?? 0), { mantissa: sign, exponent: 0 });

/** MDETERM: a square matrix's determinant, 0 for a singular one; one that is not square is #VALUE!, and a
 *  determinant past the largest number #NUM!. Worked on the equilibrated matrix and shifted back. */
export function determinant(matrix: Matrix, rule: SingularRule = OWN_VERDICT): number | SpreadsheetError {
  if (!isSquare(matrix)) return VALUE_ERROR;
  if (refusedAsNumpy(matrix, rule)) return 0;
  const balanced = equilibrated(matrix);
  const decomposition = decompose(balanced.matrix);
  if (!decomposition) return 0;
  const { mantissa, exponent } = diagonalProduct(decomposition);
  return finiteOrNum(timesPowerOfTwo(mantissa, exponent + determinantShift(balanced)));
}

/** FREQUENCY: how many values fall at or below each bin and above the one before it, in the bins'
 *  own order, and then how many lie above every bin. With no bins, the count of the values. */
function frequency(values: number[], bins: number[]): number[] {
  const sortedBins = bins.map((bin, index) => ({ bin, index })).toSorted((left, right) => left.bin - right.bin);
  const counts = Array.from({ length: bins.length + 1 }, () => 0);
  const sortedValues = values.toSorted((left, right) => left - right);
  const counted = sortedBins.reduce((cursor, { bin, index }) => {
    const reached = sortedValues.findIndex((value, position) => position >= cursor && value > bin);
    const next = reached === -1 ? sortedValues.length : reached;
    counts[index] = next - cursor;
    return next;
  }, 0);
  counts[bins.length] = sortedValues.length - counted;
  return counts;
}

/** FREQUENCY over its bins' cells, as Excel reads them: only a number is a bin, so an error is left out
 *  as text is; bins that are all errors still answer two counts, none at or below and every value above. */
export function frequencyOverBins(values: number[], binCells: CellValue[]): number[] {
  const allErrors = binCells.length > 0 && binCells.every(isSpreadsheetErrorValue);
  if (allErrors) return [0, values.length];
  return frequency(
    values,
    binCells.filter((cell): cell is number => typeof cell === "number"),
  );
}

const numberAt = (table: CellValue[][], row: number, col: number): number => {
  const cell = table[row]?.[col];
  return typeof cell === "number" ? cell : 0;
};

/** SUMPRODUCT: the sum, over every position, of the product of the tables' cells there. The tables
 *  must have one shape (#VALUE! otherwise); a cell that is not a number counts as 0, and the first
 *  error cell, in argument order, is the answer. */
export function sumOfProducts(tables: CellValue[][][]): number | SpreadsheetError {
  const [first = []] = tables;
  const width = first[0]?.length ?? 0;
  const sameShape = tables.every((table) => table.length === first.length && table.every((row) => row.length === width));
  if (!sameShape) return VALUE_ERROR;
  const error = tables.flatMap((table) => table.flat()).find(isSpreadsheetErrorValue);
  if (error) return error;
  return first.reduce<number>(
    (sum, row, r) => sum + row.reduce<number>((rowSum, _, c) => rowSum + tables.reduce((product, table) => product * numberAt(table, r, c), 1), 0),
    0,
  );
}
