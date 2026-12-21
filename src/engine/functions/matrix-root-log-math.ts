/**
 * MSQRTM and MLOGM: the principal square root and logarithm of a real square matrix, as scipy.linalg's sqrtm and
 * logm answer them where that answer is real. Both work on a real Schur form A = Z·T·Zᵀ (real-schur-math.ts; an
 * upper triangular A is its own, as scipy takes it) and answer Z·f(T)·Zᵀ, f(T) from quasi-triangular-root-math.ts
 * and quasi-triangular-log-math.ts. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { getrfReachesZeroPivot } from "./getrfVerdict";
import { transpose } from "./linear-algebra-math";
import { finiteOrNum, identity, isSquare, multiply, type Matrix } from "./matrix-math";
import { quasiTriangularLogarithm } from "./quasi-triangular-log-math";
import { quasiTriangularRoot } from "./quasi-triangular-root-math";
import { realSchur, type RealSchur } from "./real-schur-math";

// A root found for an exactly singular A squares back to it up to the rounding of R·R; where A has no root (a
// nilpotent block) rounding gives a huge root of a nearby matrix instead, whose square misses A by A's own size.
const SINGULAR_ROOT_RESIDUAL = 1e-6;

/** a·b for two square matrices of one size, which multiply cannot refuse. */
const times = (a: Matrix, b: Matrix): Matrix => {
  const product = multiply(a, b);
  return isSpreadsheetErrorValue(product) ? a : product;
};

const largestMagnitude = (m: Matrix): number => m.reduce((most, row) => row.reduce((rowMost, value) => Math.max(rowMost, Math.abs(value)), most), 0);

const isUpperTriangular = (a: Matrix): boolean => a.every((row, i) => row.every((value, j) => j >= i || value === 0));

/** A's real Schur form; an upper triangular A is its own, so a scaling for its largest entry cannot erase its smallest. */
const schurForm = (a: Matrix): RealSchur | SpreadsheetError => (isUpperTriangular(a) ? { t: a.map((row) => [...row]), z: identity(a.length) } : realSchur(a));

/** f(A) = Z·f(T)·Zᵀ through the real Schur form of a square A; #VALUE! when it is not square. */
function throughSchur(a: Matrix, f: (t: Matrix) => Matrix | SpreadsheetError): Matrix | SpreadsheetError {
  if (!isSquare(a)) return VALUE_ERROR;
  const schur = schurForm(a);
  if (isSpreadsheetErrorValue(schur)) return schur;
  const fT = f(schur.t);
  return isSpreadsheetErrorValue(fT) ? fT : finiteOrNum(times(times(schur.z, fT), transpose(schur.z)));
}

/** Whether R·R gives back A, to SINGULAR_ROOT_RESIDUAL of A's largest entry. */
const squaresBack = (root: Matrix, a: Matrix): boolean => {
  const square = times(root, root);
  const miss = largestMagnitude(square.map((row, i) => row.map((value, j) => value - (a[i]?.[j] ?? 0))));
  return miss <= SINGULAR_ROOT_RESIDUAL * largestMagnitude(a);
};

/** MSQRTM: scipy.linalg.sqrtm(A) where it is real; #NUM! for a negative real eigenvalue (scipy answers a complex
 *  root), a zero eigenvalue the root cannot be found for, or an exactly singular A whose found root does not square
 *  back to it (rounding gave a root of a nearby matrix, as for {1,1;-1,-1}, which has none). */
export function matrixSquareRoot(a: Matrix): Matrix | SpreadsheetError {
  const root = throughSchur(a, quasiTriangularRoot);
  if (isSpreadsheetErrorValue(root) || !getrfReachesZeroPivot(a)) return root;
  return squaresBack(root, a) ? root : NUM_ERROR;
}

/** MLOGM: scipy.linalg.logm(A) where it is real; #NUM! for an exactly singular A (no logarithm; scipy answers
 *  finite numbers), judged as MINVERSE judges it before rounding can move its zero eigenvalue, or a negative real
 *  eigenvalue (scipy answers a complex logarithm). */
export function matrixLogarithm(a: Matrix): Matrix | SpreadsheetError {
  if (isSquare(a) && getrfReachesZeroPivot(a)) return NUM_ERROR;
  return throughSchur(a, quasiTriangularLogarithm);
}
