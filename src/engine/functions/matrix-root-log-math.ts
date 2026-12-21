/**
 * MSQRTM and MLOGM: the principal square root and logarithm of a real square matrix, as scipy.linalg's sqrtm and
 * logm answer them where that answer is real. Both work on a real Schur form A = Z·T·Zᵀ (real-schur-math.ts; an
 * triangular A is its own, a lower triangular one through its transpose) and answer Z·f(T)·Zᵀ, f(T) from quasi-triangular-root-math.ts
 * and quasi-triangular-log-math.ts. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { transpose } from "./linear-algebra-math";
import { finiteOrNum, identity, isSingularAsMinverse, isSquare, multiply, type Matrix } from "./matrix-math";
import { quasiTriangularLogarithm } from "./quasi-triangular-log-math";
import { quasiTriangularRoot } from "./quasi-triangular-root-math";
import { realSchur, type RealSchur } from "./real-schur-math";

/** a·b for two square matrices of one size, which multiply cannot refuse. */
const times = (a: Matrix, b: Matrix): Matrix => {
  const product = multiply(a, b);
  return isSpreadsheetErrorValue(product) ? a : product;
};

const isUpperTriangular = (a: Matrix): boolean => a.every((row, i) => row.every((value, j) => j >= i || value === 0));

/** A's real Schur form; an upper triangular A is its own, so a scaling for its largest entry cannot erase its smallest. */
const schurForm = (a: Matrix): RealSchur | SpreadsheetError => (isUpperTriangular(a) ? { t: a.map((row) => [...row]), z: identity(a.length) } : realSchur(a));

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

/** f(A) for a square A that MINVERSE does not refuse as singular: a singular one's zero eigenvalues reach the Schur
 *  form moved off 0 by rounding, so neither its root nor (it has none) its logarithm is found reliably. */
function nonsingularThroughSchur(a: Matrix, f: (t: Matrix) => Matrix | SpreadsheetError): Matrix | SpreadsheetError {
  if (isSquare(a) && isSingularAsMinverse(a)) return NUM_ERROR;
  return throughSchur(a, f);
}

/** MSQRTM: scipy.linalg.sqrtm(A) where it is real and A is not singular; #NUM! for a negative real eigenvalue (scipy
 *  answers a complex root) or a singular A (scipy answers a root, infinities or a root of a nearby matrix). */
export const matrixSquareRoot = (a: Matrix): Matrix | SpreadsheetError => nonsingularThroughSchur(a, quasiTriangularRoot);

/** MLOGM: scipy.linalg.logm(A) where it is real; #NUM! for a singular A (no logarithm; scipy answers finite numbers)
 *  or a negative real eigenvalue (scipy answers a complex logarithm). */
export const matrixLogarithm = (a: Matrix): Matrix | SpreadsheetError => nonsingularThroughSchur(a, quasiTriangularLogarithm);
