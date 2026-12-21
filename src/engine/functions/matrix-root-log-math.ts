/**
 * MSQRTM and MLOGM: the principal square root and logarithm of a real square matrix, as scipy.linalg's sqrtm and
 * logm answer them where that answer is real. Both work on the real Schur form A = Z·T·Zᵀ (real-schur-math.ts)
 * and answer Z·f(T)·Zᵀ. The root of T is Higham's block method (quasi-triangular-root-math.ts); the logarithm is
 * inverse scaling and squaring (Kenney and Laub 1989): T's root taken k times until it lies within a quarter of I in
 * the 1-norm, then log(I + X) by the Gauss–Legendre rule, which equals the diagonal Padé approximant, times 2^k. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { gaussRule } from "./gauss-nodes-math";
import { transpose } from "./linear-algebra-math";
import { finiteOrNum, identity, inverse, isSquare, multiply, type Matrix } from "./matrix-math";
import { diagonalBlocks, quasiTriangularRoot } from "./quasi-triangular-root-math";
import { realSchur } from "./real-schur-math";

// With ‖X‖₁ at most this, the [m/m] Padé approximant of log(I + X) for the degree below is accurate to rounding.
const CLOSE_TO_IDENTITY = 0.25;
const PADE_DEGREE = 8;
// Each root halves log(T); past this many T's root is as close to I as rounding lets it get.
const MAX_ROOTS = 64;
// Gauss–Legendre nodes lie on [−1, 1]; the logarithm's integral runs over [0, 1].
const HALF_INTERVAL = 0.5;

const oneNorm = (m: Matrix): number =>
  transpose(m).reduce(
    (most, column) =>
      Math.max(
        most,
        column.reduce((sum, value) => sum + Math.abs(value), 0),
      ),
    0,
  );

const minusIdentity = (m: Matrix): Matrix => m.map((row, i) => row.map((value, j) => (i === j ? value - 1 : value)));

/** a·b for two square matrices of one size, which multiply cannot refuse. */
const times = (a: Matrix, b: Matrix): Matrix => {
  const product = multiply(a, b);
  return isSpreadsheetErrorValue(product) ? a : product;
};

/** f(A) = Z·f(T)·Zᵀ from f(T), #NUM! when an entry is not finite. */
const backTransformed = (z: Matrix, fT: Matrix | SpreadsheetError): Matrix | SpreadsheetError =>
  isSpreadsheetErrorValue(fT) ? fT : finiteOrNum(times(times(z, fT), transpose(z)));

/** f applied through the real Schur form of a square matrix; #VALUE! when it is not square. */
function throughSchur(a: Matrix, f: (t: Matrix) => Matrix | SpreadsheetError): Matrix | SpreadsheetError {
  if (!isSquare(a)) return VALUE_ERROR;
  const schur = realSchur(a);
  return isSpreadsheetErrorValue(schur) ? schur : backTransformed(schur.z, f(schur.t));
}

/** MSQRTM: scipy.linalg.sqrtm(A) where it is real; #NUM! for a negative real eigenvalue (scipy answers a complex
 *  root) or a repeated zero eigenvalue the root does not exist for (scipy answers non-finite entries). */
export const matrixSquareRoot = (a: Matrix): Matrix | SpreadsheetError => throughSchur(a, quasiTriangularRoot);

/** T's root taken until it lies within CLOSE_TO_IDENTITY of I: that root and how many were taken. */
function rootsTowardIdentity(t: Matrix, count = 0): { root: Matrix; count: number } | SpreadsheetError {
  if (oneNorm(minusIdentity(t)) <= CLOSE_TO_IDENTITY) return { root: t, count };
  if (count >= MAX_ROOTS) return NUM_ERROR;
  const next = quasiTriangularRoot(t);
  return isSpreadsheetErrorValue(next) ? next : rootsTowardIdentity(next, count + 1);
}

/** One node's term w·X·(I + x·X)⁻¹ of log(I + X) = ∫₀¹ X·(I + s·X)⁻¹ ds, with the rule moved to [0, 1]. */
function padeTerm(x: Matrix, node: number, weight: number): Matrix | SpreadsheetError {
  const at = HALF_INTERVAL * (1 + node);
  const shifted = identity(x.length).map((row, i) => row.map((value, j) => value + at * (x[i]?.[j] ?? 0)));
  const inv = inverse(shifted);
  return isSpreadsheetErrorValue(inv) ? inv : times(x, inv).map((row) => row.map((value) => HALF_INTERVAL * weight * value));
}

/** log(I + X) by the PADE_DEGREE-point Gauss–Legendre rule. */
function padeLogarithm(x: Matrix): Matrix | SpreadsheetError {
  const rule = gaussRule("legendre", PADE_DEGREE, 0);
  if (rule === null) return NUM_ERROR;
  const zero = x.map((row) => row.map(() => 0));
  return rule.nodes.reduce<Matrix | SpreadsheetError>((sum, node, index) => {
    const term = isSpreadsheetErrorValue(sum) ? sum : padeTerm(x, node, rule.weights[index] ?? 0);
    return isSpreadsheetErrorValue(sum) || isSpreadsheetErrorValue(term) ? term : sum.map((row, i) => row.map((value, j) => value + (term[i]?.[j] ?? 0)));
  }, zero);
}

/** log(T) for quasi triangular T; #NUM! for a real eigenvalue at or below zero. */
function quasiTriangularLogarithm(t: Matrix): Matrix | SpreadsheetError {
  if (diagonalBlocks(t).some(({ start, size }) => size === 1 && (t[start]?.[start] ?? 0) <= 0)) return NUM_ERROR;
  const scaled = rootsTowardIdentity(t);
  if (isSpreadsheetErrorValue(scaled)) return scaled;
  const log = padeLogarithm(minusIdentity(scaled.root));
  return isSpreadsheetErrorValue(log) ? log : log.map((row) => row.map((value) => value * 2 ** scaled.count));
}

/** MLOGM: scipy.linalg.logm(A) where it is real; #NUM! for a zero eigenvalue (no logarithm) or a negative real
 *  one (scipy answers a complex logarithm). */
export const matrixLogarithm = (a: Matrix): Matrix | SpreadsheetError => throughSchur(a, quasiTriangularLogarithm);
