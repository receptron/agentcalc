/**
 * MRANK and MNORM over plain numbers, as numpy.linalg.matrix_rank and numpy.linalg.norm answer them;
 * the singular values come from svd-math.ts.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { finiteOrNum, type Matrix } from "./matrix-math";
import { euclidean, transpose } from "./linear-algebra-math";
import { largestMagnitude } from "./equilibration";
import { singularValueDecomposition } from "./svd-math";

/** numpy's ord: a number (±Infinity for "inf" and "-inf"), "fro" or "nuc". */
export type NormOrder = number | "fro" | "nuc";

const singularValues = (matrix: Matrix): number[] | SpreadsheetError => {
  const svd = singularValueDecomposition(matrix);
  return isSpreadsheetErrorValue(svd) ? svd : svd.values;
};

/** MRANK: how many singular values exceed `tolerance`, by default σmax·max(m, n)·ε as numpy's; one below 0 is #NUM!. */
export function matrixRank(matrix: Matrix, tolerance?: number): number | SpreadsheetError {
  if (tolerance !== undefined && !(tolerance >= 0)) return NUM_ERROR;
  const values = singularValues(matrix);
  if (isSpreadsheetErrorValue(values)) return values;
  const size = Math.max(matrix.length, matrix[0]?.length ?? 0);
  // ε first, so a largest value near the largest number does not overflow the product.
  const threshold = tolerance ?? (values[0] ?? 0) * Number.EPSILON * size;
  return values.filter((value) => value > threshold).length;
}

const sumOfMagnitudes = (values: readonly number[]): number => values.reduce((sum, value) => sum + Math.abs(value), 0);

const smallest = (values: readonly number[]): number => values.reduce((least, value) => Math.min(least, value), Number.POSITIVE_INFINITY);

/** (Σ|x|ᵖ)^(1/p), worked beside the largest magnitude (the smallest for p below 0) so no power overflows. */
function powerNorm(magnitudes: number[], p: number): number {
  const scale = p > 0 ? largestMagnitude(magnitudes) : smallest(magnitudes);
  if (scale === 0) return 0;
  return scale * magnitudes.reduce((sum, value) => sum + (value / scale) ** p, 0) ** (1 / p);
}

/** numpy's norm of a 1-D vector: the p-norm for any p, ±Infinity the largest and smallest magnitude, 0 the count of non-zero entries. */
function vectorNorm(values: readonly number[], p: number): number {
  const magnitudes = values.map(Math.abs);
  if (p === Number.POSITIVE_INFINITY) return largestMagnitude(magnitudes);
  if (p === Number.NEGATIVE_INFINITY) return smallest(magnitudes);
  if (p === 0) return magnitudes.filter((value) => value !== 0).length;
  if (p === 1) return sumOfMagnitudes(values);
  return p === 2 ? euclidean(values) : powerNorm(magnitudes, p);
}

/** The largest (or, with `smallest`, the smallest) sum of magnitudes along the rows. */
const rowSums = (matrix: Matrix, least: boolean): number => {
  const sums = matrix.map(sumOfMagnitudes);
  return least ? smallest(sums) : largestMagnitude(sums);
};

/** numpy's matrix norm for a number ord: ±1 the column sums, ±2 the singular values, ±Infinity the row sums. */
function numberedMatrixNorm(matrix: Matrix, ord: number): number | SpreadsheetError {
  if (Math.abs(ord) === 1) return rowSums(transpose(matrix), ord < 0);
  if (Math.abs(ord) === Number.POSITIVE_INFINITY) return rowSums(matrix, ord < 0);
  if (Math.abs(ord) !== 2) return VALUE_ERROR;
  const values = singularValues(matrix);
  if (isSpreadsheetErrorValue(values)) return values;
  return (ord > 0 ? values[0] : values.at(-1)) ?? 0;
}

const isVector = (matrix: Matrix): boolean => matrix.length === 1 || matrix.every((row) => row.length === 1);

/** MNORM: Frobenius for "fro", the sum of the singular values for "nuc"; a number ord reads a single
 *  row or column as numpy's 1-D vector, any other matrix by numberedMatrixNorm. */
export function matrixNorm(matrix: Matrix, ord: NormOrder): number | SpreadsheetError {
  if (ord === "fro") return finiteOrNum(euclidean(matrix.flat()));
  if (ord === "nuc") {
    const values = singularValues(matrix);
    return isSpreadsheetErrorValue(values) ? values : finiteOrNum(values.reduce((sum, value) => sum + value, 0));
  }
  if (isVector(matrix)) return finiteOrNum(vectorNorm(matrix.flat(), ord));
  const answer = numberedMatrixNorm(matrix, ord);
  return isSpreadsheetErrorValue(answer) ? answer : finiteOrNum(answer);
}
