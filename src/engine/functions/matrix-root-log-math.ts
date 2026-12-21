/**
 * MSQRTM and MLOGM: the principal square root and logarithm of a real square matrix, as scipy.linalg's sqrtm and
 * logm answer them where that answer is real. Both work on a real Schur form A = Z·T·Zᵀ (real-schur-math.ts; an
 * triangular A is its own, a lower triangular one through its transpose) and answer Z·f(T)·Zᵀ, f(T) from quasi-triangular-root-math.ts
 * and quasi-triangular-log-math.ts. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { shiftedMatrix, transpose } from "./linear-algebra-math";
import { finiteOrNum, identity, isSingularAsMinverse, isSquare, multiply, type Matrix } from "./matrix-math";
import { nearIdentityLogarithm, quasiTriangularLogarithm } from "./quasi-triangular-log-math";
import { diagonalBlocks, quasiTriangularRoot, tinyHalfShift } from "./quasi-triangular-root-math";
import { realSchur, type RealSchur } from "./real-schur-math";

/** a·b for two square matrices of one size, which multiply cannot refuse. */
const times = (a: Matrix, b: Matrix): Matrix => {
  const product = multiply(a, b);
  return isSpreadsheetErrorValue(product) ? a : product;
};

const isUpperTriangular = (a: Matrix): boolean => a.every((row, i) => row.every((value, j) => j >= i || value === 0));

/** Whether a 2×2 diagonal block is in standard form (equal diagonal entries, off-diagonal ones of opposite signs) with
 *  nothing below the next diagonal entry to its left. */
const isStandardPair = (a: Matrix, start: number): boolean =>
  a[start]?.[start] === a[start + 1]?.[start + 1] &&
  Math.sign(a[start]?.[start + 1] ?? 0) * Math.sign(a[start + 1]?.[start] ?? 0) < 0 &&
  (a[start + 2]?.[start + 1] ?? 0) === 0;

/** Whether A is already a standard real Schur form: zero below its first subdiagonal, and its 2×2 blocks standard. */
const isStandardQuasiTriangular = (a: Matrix): boolean =>
  a.every((row, i) => row.every((value, j) => j >= i - 1 || value === 0)) &&
  diagonalBlocks(a).every(({ start, size }) => size === 1 || isStandardPair(a, start));

/** A's real Schur form; one already standard (an upper triangular one, or one with standard pairs) is its own, so
 *  neither a scaling for its largest entry nor the iteration's deflation can erase its smallest. */
const schurForm = (a: Matrix): RealSchur | SpreadsheetError =>
  isStandardQuasiTriangular(a) ? { t: a.map((row) => [...row]), z: identity(a.length) } : realSchur(a);

/** f(A) = Z·f(T)·Zᵀ through the real Schur form of a square A, and f(Aᵀ)ᵀ for a lower triangular A, so that it too
 *  is its own Schur form; #VALUE! when A is not square. */
function throughSchur(a: Matrix, f: (t: Matrix) => Matrix | SpreadsheetError): Matrix | SpreadsheetError {
  if (!isSquare(a)) return VALUE_ERROR;
  if (!isUpperTriangular(a) && isUpperTriangular(transpose(a))) {
    const ofTranspose = throughSchur(transpose(a), f);
    return isSpreadsheetErrorValue(ofTranspose) ? ofTranspose : transpose(ofTranspose);
  }
  const schur = schurForm(a);
  if (isSpreadsheetErrorValue(schur)) return schur;
  const fT = f(schur.t);
  return isSpreadsheetErrorValue(fT) ? fT : finiteOrNum(times(times(schur.z, fT), transpose(schur.z)));
}

/** f(A) for a square A that MINVERSE does not refuse as singular (a singular one's zero eigenvalues reach the Schur
 *  form moved off 0 by rounding, so neither its root nor, it has none, its logarithm is found reliably), from A
 *  shifted by 2^-2h for its half shift h, with `unshift` bringing the answer back. */
function nonsingularThroughSchur(
  a: Matrix,
  f: (t: Matrix) => Matrix | SpreadsheetError,
  unshift: (answer: Matrix, half: number) => Matrix,
): Matrix | SpreadsheetError {
  if (isSquare(a) && isSingularAsMinverse(a)) return NUM_ERROR;
  const half = tinyHalfShift(a);
  const answer = throughSchur(shiftedMatrix(a, -2 * half), f);
  return isSpreadsheetErrorValue(answer) ? answer : unshift(answer, half);
}

/** MSQRTM: scipy.linalg.sqrtm(A) where it is real and A is not singular; #NUM! for a negative real eigenvalue (scipy
 *  answers a complex root) or a singular A (scipy answers a root, infinities or a root of a nearby matrix). */
export const matrixSquareRoot = (a: Matrix): Matrix | SpreadsheetError =>
  nonsingularThroughSchur(a, quasiTriangularRoot, (root, half) => shiftedMatrix(root, half));

/** MLOGM: scipy.linalg.logm(A) where it is real; #NUM! for a singular A (no logarithm; scipy answers finite numbers)
 *  or a negative real eigenvalue (scipy answers a complex logarithm). A within a quarter of I and not already a Schur
 *  form skips the Schur form. */
export function matrixLogarithm(a: Matrix): Matrix | SpreadsheetError {
  const direct = isSquare(a) && !isStandardQuasiTriangular(a) ? nearIdentityLogarithm(a) : null;
  if (direct !== null) return isSpreadsheetErrorValue(direct) ? direct : finiteOrNum(direct);
  return nonsingularThroughSchur(a, quasiTriangularLogarithm, (log, half) =>
    log.map((row, i) => row.map((value, j) => value + (i === j ? 2 * half * Math.LN2 : 0))),
  );
}
