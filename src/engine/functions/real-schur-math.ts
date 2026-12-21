/**
 * MSCHUR: the real Schur decomposition A = Z·T·Zᵀ as scipy.linalg.schur(A) answers it through LAPACK's gees:
 * a matrix whose largest magnitude lies outside [smlnum, bignum] scaled to that edge, the eigenvalues it
 * isolates permuted out (eigenvalue-isolation-math.ts), the rest reduced to Hessenberg form
 * (hessenberg-form-math.ts) and iterated to quasi-triangular form (schur-iteration-math.ts), the permutation
 * undone on Z's rows and the scaling on T. T is upper triangular but for standard 2×2 blocks, one per complex
 * conjugate pair of eigenvalues, unless undoing the scaling of a tiny matrix underflows a block's entry. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isolateEigenvalues, restoreIsolatedRows } from "./eigenvalue-isolation-math";
import { reduceBlockToHessenberg } from "./hessenberg-form-math";
import type { Matrix } from "./matrix-math";
import { schurIteration } from "./schur-iteration-math";

export interface RealSchur {
  /** Quasi upper triangular. */
  t: Matrix;
  /** Orthogonal, with A = Z·T·Zᵀ. */
  z: Matrix;
}

// gees's smlnum = √safmin/ε and bignum = 1/smlnum, as powers of two.
export const SMALL_NORM = 2 ** -459;
const BIG_NORM = 1 / SMALL_NORM;
// hseqr clears T below its first subdiagonal.
const SUBDIAGONALS_KEPT = 1;

const largestMagnitude = (matrix: Matrix): number => matrix.reduce((most, row) => row.reduce((rowMost, value) => Math.max(rowMost, Math.abs(value)), most), 0);

/** The norm gees scales the matrix to, or null when it is already in range. */
function scaledNorm(norm: number): number | null {
  if (norm > 0 && norm < SMALL_NORM) return SMALL_NORM;
  return norm > BIG_NORM ? BIG_NORM : null;
}

const scaled = (matrix: Matrix, factor: number): Matrix => matrix.map((row) => row.map((value) => value * factor));

/** T with every entry below the first subdiagonal set to zero. */
const clearedBelow = (t: Matrix): Matrix => t.map((row, i) => row.map((value, j) => (i - j > SUBDIAGONALS_KEPT ? 0 : value)));

/** The Schur form of a matrix already in gees's range; null when the iteration does not settle. */
function schurInRange(matrix: Matrix): RealSchur | null {
  const t = matrix.map((row) => [...row]);
  const isolation = isolateEigenvalues(t);
  const z = reduceBlockToHessenberg(t, isolation.lo, isolation.hi);
  if (!schurIteration(t, z, isolation.lo, isolation.hi)) return null;
  restoreIsolatedRows(z, isolation);
  return { t: clearedBelow(t), z };
}

/** scipy.linalg.schur(A) for a square A; #NUM! when an entry is not finite or the iteration does not settle. */
export function realSchur(matrix: Matrix): RealSchur | SpreadsheetError {
  const norm = largestMagnitude(matrix);
  if (!Number.isFinite(norm)) return NUM_ERROR;
  const target = scaledNorm(norm);
  const found = schurInRange(target === null ? matrix : scaled(matrix, target / norm));
  if (found === null) return NUM_ERROR;
  return target === null ? found : { t: scaled(found.t, norm / target), z: found.z };
}
