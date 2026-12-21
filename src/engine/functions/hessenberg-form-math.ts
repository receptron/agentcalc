/**
 * MHESS: the Hessenberg decomposition A = Q·H·Qᵀ as scipy.linalg.hessenberg(A, calc_q=True) answers it through
 * LAPACK's gehrd (unblocked, gehd2) and orghr: one larfg reflector per column, so H and Q carry LAPACK's signs.
 * The block reduction also serves MSCHUR, which reduces only the rows and columns its balancing leaves. Pure.
 */

import { reflectorOf, reflectRows, type Reflector } from "./factorization-math";
import { identity, type Matrix } from "./matrix-math";

export interface HessenbergForm {
  /** Upper Hessenberg: zero below the first subdiagonal. */
  h: Matrix;
  /** Orthogonal, with A = Q·H·Qᵀ. */
  q: Matrix;
}

// larfg's safmin/ε: below it larfg rescales, and the reflector is taken as factorization-math.ts makes it.
const RESCALE_BELOW = 2 ** -969;

/** larfg with its tail times 1/(α − β), as LAPACK scales it, rather than divided by α − β. */
export function lapackReflector(column: readonly number[]): Reflector {
  const reflector = reflectorOf(column);
  if (reflector.tau === 0 || Math.abs(reflector.beta) < RESCALE_BELOW) return reflector;
  const reciprocal = 1 / ((column[0] ?? 0) - reflector.beta);
  return { ...reflector, v: column.map((value, i) => (i === 0 ? 1 : value * reciprocal)) };
}

/** M·H on the columns from `first` on, for the rows up to `lastRow`, as larf's rank-one update: w_i·(τ·v_j). */
function reflectColumns(m: Matrix, { v, tau }: Reflector, first: number, lastRow: number): void {
  if (tau === 0) return;
  const t = v.map((vj) => tau * vj);
  m.slice(0, lastRow + 1).forEach((cells) => {
    const w = v.reduce((sum, vj, j) => sum + (cells[first + j] ?? 0) * vj, 0);
    t.forEach((tj, j) => (cells[first + j] = (cells[first + j] ?? 0) - w * tj));
  });
}

/** gehd2's step at column i of the block lo..hi: the reflector from the right, then from the left, then into Q. */
function reduceColumn(a: Matrix, q: Matrix, i: number, hi: number): void {
  const reflector = lapackReflector(a.slice(i + 1, hi + 1).map((cells) => cells[i] ?? 0));
  reflectColumns(a, reflector, i + 1, hi);
  reflectRows(a, reflector, i + 1, i + 1);
  reflectColumns(q, reflector, i + 1, q.length - 1);
  a.slice(i + 1, hi + 1).forEach((cells, offset) => (cells[i] = offset === 0 ? reflector.beta : 0));
}

/** Reduces rows and columns lo..hi of `a` to upper Hessenberg form in place, as gehrd does given lo and hi;
 *  answers Q, the identity outside the block. */
export function reduceBlockToHessenberg(a: Matrix, lo: number, hi: number): Matrix {
  const q = identity(a.length);
  Array.from({ length: Math.max(0, hi - lo - 1) }, (_, offset) => lo + offset).forEach((i) => reduceColumn(a, q, i, hi));
  return q;
}

/** scipy.linalg.hessenberg(A, calc_q=True): a matrix of side 2 or less is its own form, with Q the identity. */
export function hessenbergForm(matrix: Matrix): HessenbergForm {
  const h = matrix.map((row) => [...row]);
  const q = reduceBlockToHessenberg(h, 0, h.length - 1);
  return { h, q };
}
