/**
 * MEIGEN: the eigenvalues and eigenvectors of a symmetric matrix by cyclic Jacobi rotations, as
 * numpy.linalg.eigh answers them: values ascending, each vector of unit length (its sign by
 * withLeadingPositive, as numpy's is implementation-defined).
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { identity, type Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { scaleExponent } from "./equilibration";
import {
  euclidean,
  jacobiRotation,
  needsRotation,
  rotatePair,
  roundingFloor,
  shiftedMatrix,
  symmetricPart,
  transpose,
  upperPairs,
  withLeadingPositive,
} from "./linear-algebra-math";

// Jacobi's off-diagonal entries shrink quadratically once small, so a converging matrix needs far fewer
// sweeps than this; it only bounds the work.
const MAX_SWEEPS = 100;

export interface Eigen {
  /** Ascending. */
  values: number[];
  /** n×n, the vector of values[j] in column j. */
  vectors: Matrix;
}

/** Rotates rows p and q, then columns p and q, of `a` (Jᵀ·A·J), and columns p and q of the vectors. */
function rotate(a: Matrix, vectorColumns: Matrix, [p, q]: [number, number], floor: number): boolean {
  const rowP = a[p] ?? [];
  const rowQ = a[q] ?? [];
  const [app = 0, apq = 0, aqq = 0] = [rowP[p], rowP[q], rowQ[q]];
  if (!needsRotation(app, aqq, apq, floor)) return false;
  const rotation = jacobiRotation(app, aqq, apq);
  rotatePair(rowP, rowQ, rotation);
  a.forEach((row) => {
    const [xp = 0, xq = 0] = [row[p], row[q]];
    row[p] = rotation.cos * xp - rotation.sin * xq;
    row[q] = rotation.sin * xp + rotation.cos * xq;
  });
  rowP[q] = 0;
  rowQ[p] = 0;
  rotatePair(vectorColumns[p] ?? [], vectorColumns[q] ?? [], rotation);
  return true;
}

/** Sweeps until one rotates nothing, or the limit; false when the limit is reached first. */
function diagonalize(a: Matrix, vectorColumns: Matrix): boolean {
  const pairs = upperPairs(a.length);
  const floor = roundingFloor(euclidean(a.flat()));
  const sweep = (): boolean => pairs.reduce((rotated, pair) => rotate(a, vectorColumns, pair, floor) || rotated, false);
  return Array.from({ length: MAX_SWEEPS }).some(() => !sweep());
}

/** The values ascending, each with its vector, signed. */
function ordered(values: number[], vectorColumns: Matrix): Eigen {
  const order = values.map((value, index) => ({ value, index })).toSorted((left, right) => left.value - right.value);
  const columns = order.map(({ index }) => withLeadingPositive(vectorColumns[index] ?? []));
  return { values: order.map(({ value }) => value), vectors: transpose(columns) };
}

/** The eigen decomposition of a symmetric matrix: #VALUE! when it is not one (symmetricPart), #NUM! when
 *  a value passes the largest number or the sweeps do not settle. Worked on the matrix shifted by a power
 *  of two to bring its largest magnitude into [1, 2), so no rotation overflows. */
export function symmetricEigen(matrix: Matrix): Eigen | SpreadsheetError {
  const symmetric = symmetricPart(matrix);
  if (isSpreadsheetErrorValue(symmetric)) return symmetric;
  const exponent = scaleExponent(symmetric.flat());
  const a = shiftedMatrix(symmetric, -exponent);
  const vectorColumns = identity(a.length);
  if (!diagonalize(a, vectorColumns)) return NUM_ERROR;
  const values = a.map((row, index) => timesPowerOfTwo(row[index] ?? 0, exponent));
  return values.every(Number.isFinite) ? ordered(values, vectorColumns) : NUM_ERROR;
}
