/**
 * The first two steps LAPACK's geev takes before its QR iteration, each on a square matrix in place:
 * balancing (rows and columns scaled by powers of two until each row and its column have comparable
 * norms, as gebal does, so the eigenvalues keep their accuracy) and Householder reduction to upper
 * Hessenberg form (gehrd), which keeps the eigenvalues. Pure apart from the matrix it is given.
 */

import { dot } from "./linear-algebra-math";
import { identity, type Matrix } from "./matrix-math";

const RADIX = 2;
const RADIX_SQUARED = RADIX * RADIX;
// gebal scales a row and its column only when that shrinks their combined norm below this share.
const WORTHWHILE_SHRINK = 0.95;
// Each pass rescales by powers of two only, and settles within a few passes; this bounds the work.
const MAX_BALANCE_PASSES = 100;

export const entry = (a: Matrix, row: number, col: number): number => a[row]?.[col] ?? 0;

export function setEntry(a: Matrix, row: number, col: number, value: number): void {
  const cells = a[row];
  if (cells) cells[col] = value;
}

/** The sums of magnitudes off the diagonal along column i and along row i. */
function offDiagonalNorms(a: Matrix, i: number): { column: number; row: number } {
  return a.reduce((norms, cells, j) => (j === i ? norms : { column: norms.column + Math.abs(cells[i] ?? 0), row: norms.row + Math.abs(entry(a, i, j)) }), {
    column: 0,
    row: 0,
  });
}

/** The power of two to scale column i by (and row i by its inverse) to bring their norms together. */
function balancingFactor(column: number, row: number): number {
  let factor = 1;
  let scaled = column;
  while (scaled < row / RADIX) [factor, scaled] = [factor * RADIX, scaled * RADIX_SQUARED];
  while (scaled > row * RADIX) [factor, scaled] = [factor / RADIX, scaled / RADIX_SQUARED];
  return (scaled + row) / factor < WORTHWHILE_SHRINK * (column + row) ? factor : 1;
}

/** Balances row and column i, recording the factor in `scales`; true when they were rescaled. */
function balanceAt(a: Matrix, i: number, scales: number[]): boolean {
  const { column, row } = offDiagonalNorms(a, i);
  if (column === 0 || row === 0) return false;
  const factor = balancingFactor(column, row);
  if (factor === 1) return false;
  scales[i] = (scales[i] ?? 1) * factor;
  a.forEach((cells, j) => {
    cells[i] = (cells[i] ?? 0) * factor;
    if (j === i) cells.forEach((value, k) => (cells[k] = value / factor));
  });
  return true;
}

/** Balances `a` in place, as gebal's scaling: passes over every row until one rescales nothing. Answers the
 *  diagonal D of the scaling (the balanced matrix is D⁻¹·A·D), so an eigenvector y of it is D·y of A. */
export function balance(a: Matrix): number[] {
  const scales = a.map(() => 1);
  Array.from({ length: MAX_BALANCE_PASSES }).some(() => !a.reduce((rescaled, _row, i) => balanceAt(a, i, scales) || rescaled, false));
  return scales;
}

/** The Householder vector v (with H = I − 2·v·vᵀ/vᵀv) that maps `column` onto a multiple of its first unit
 *  vector, and that multiple; null when the column is already zero. */
function reflector(column: number[]): { v: number[]; head: number } | null {
  const size = Math.sqrt(dot(column, column));
  if (size === 0) return null;
  const head = (column[0] ?? 0) > 0 ? -size : size;
  const v = column.map((value, index) => (index === 0 ? value - head : value));
  return dot(v, v) === 0 ? null : { v, head };
}

/** M·H on the columns of `m` from `first` on. */
function reflectFromRight(m: Matrix, v: number[], first: number, twiceInverseLength: number): void {
  m.forEach((cells) => {
    const f = twiceInverseLength * v.reduce((sum, vj, j) => sum + (cells[first + j] ?? 0) * vj, 0);
    v.forEach((vj, j) => (cells[first + j] = (cells[first + j] ?? 0) - f * vj));
  });
}

/** H·A on rows from `first` on and columns from `fromCol` on, then A·H and Z·H on columns from `first` on. */
function reflect(a: Matrix, z: Matrix, v: number[], first: number, fromCol: number): void {
  const twiceInverseLength = 2 / dot(v, v);
  a[0]?.forEach((_, col) => {
    if (col < fromCol) return;
    const f = twiceInverseLength * v.reduce((sum, vi, i) => sum + vi * entry(a, first + i, col), 0);
    v.forEach((vi, i) => setEntry(a, first + i, col, entry(a, first + i, col) - f * vi));
  });
  reflectFromRight(a, v, first, twiceInverseLength);
  reflectFromRight(z, v, first, twiceInverseLength);
}

/** Reduces `a` to upper Hessenberg form in place by Householder reflections, column by column; answers
 *  the orthogonal Z they make, with A = Z·H·Zᵀ. */
export function reduceToHessenberg(a: Matrix): Matrix {
  const z = identity(a.length);
  a.slice(0, Math.max(0, a.length - 2)).forEach((_, k) => {
    const column = a.slice(k + 1).map((cells) => cells[k] ?? 0);
    const found = reflector(column);
    if (found === null) return;
    reflect(a, z, found.v, k + 1, k);
    a.slice(k + 1).forEach((cells, i) => (cells[k] = i === 0 ? found.head : 0));
  });
  return z;
}
