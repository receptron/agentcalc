/**
 * MQR and MLU: the Householder QR factorization A = Q·R as numpy.linalg.qr(A) ("reduced") answers it through
 * LAPACK's geqrf and orgqr, and the LU factorization A = P·L·U with partial pivoting as scipy.linalg.lu
 * answers it through getrf. Both take any non-empty matrix, k = min(rows, columns). Pure.
 */

import { euclidean, transpose } from "./linear-algebra-math";
import { scaleExponent } from "./equilibration";
import { identity, type Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";

export interface Qr {
  /** rows × k, orthonormal columns. */
  q: Matrix;
  /** k × columns, upper triangular. */
  r: Matrix;
}

export interface Lu {
  /** rows × rows permutation matrix. */
  p: Matrix;
  /** rows × k, unit lower triangular. */
  l: Matrix;
  /** k × columns, upper triangular. */
  u: Matrix;
}

// larfg rescales a column whose β is below safmin/ε (LAPACK's dlamch('S')/dlamch('E')).
const SMALLEST_BETA = 2 ** -970;

/** One Householder reflector H = I − τ·v·vᵀ with v₀ = 1, as LAPACK's larfg makes it for the column x. */
export interface Reflector {
  v: number[];
  tau: number;
  beta: number;
}

/** larfg: the reflector taking x to (β, 0, …, 0), β = −sign(x₀)·‖x‖; τ = 0 (H = I) when x is 0 below its head. */
export function reflectorOf(x: readonly number[]): Reflector {
  const alpha = x[0] ?? 0;
  const tailNorm = euclidean(x.slice(1));
  if (tailNorm === 0) return { v: x.map((_, i) => (i === 0 ? 1 : 0)), tau: 0, beta: alpha };
  const size = Math.hypot(alpha, tailNorm);
  if (size < SMALLEST_BETA) return rescaledReflector(x);
  const beta = alpha >= 0 ? -size : size;
  return { v: x.map((value, i) => (i === 0 ? 1 : value / (alpha - beta))), tau: (beta - alpha) / beta, beta };
}

/** larfg's rescue of a column so small that v and τ would lose digits to subnormals: worked on the column
 *  shifted by a power of two (exact, and v and τ do not change with scale), β shifted back. */
function rescaledReflector(x: readonly number[]): Reflector {
  const shift = scaleExponent(x);
  const reflector = reflectorOf(x.map((value) => timesPowerOfTwo(value, -shift)));
  return { ...reflector, beta: timesPowerOfTwo(reflector.beta, shift) };
}

/** H·M on rows from `first` on, for the columns from `fromCol` on. */
export function reflectRows(m: Matrix, { v, tau }: Reflector, first: number, fromCol: number): void {
  if (tau === 0) return;
  (m[0] ?? []).forEach((_, col) => {
    if (col < fromCol) return;
    const f = tau * v.reduce((sum, vi, i) => sum + vi * (m[first + i]?.[col] ?? 0), 0);
    v.forEach((vi, i) => {
      const row = m[first + i];
      if (row) row[col] = (row[col] ?? 0) - f * vi;
    });
  });
}

/** R (all rows) and the reflectors of each column in turn, H_k·…·H₁·A = R. */
function householderReduction(matrix: Matrix): { r: Matrix; reflectors: Reflector[] } {
  const k = Math.min(matrix.length, matrix[0]?.length ?? 0);
  const r = matrix.map((row) => [...row]);
  const reflectors = Array.from({ length: k }, (_, j) => {
    const reflector = reflectorOf(r.slice(j).map((row) => row[j] ?? 0));
    reflectRows(r, reflector, j, j);
    r.slice(j).forEach((row, i) => (row[j] = i === 0 ? reflector.beta : 0));
    return reflector;
  });
  return { r, reflectors };
}

/** Q·M for Q = H₁·H₂·…·H_k, the reflectors applied in reverse to M's rows. */
function timesReflectors(m: Matrix, reflectors: readonly Reflector[]): Matrix {
  const k = reflectors.length;
  reflectors.toReversed().forEach((reflector, offset) => reflectRows(m, reflector, k - 1 - offset, 0));
  return m;
}

/** R from the reflectors of each column, then H₁·H₂·…·H_k applied to the requested columns of I. */
function qrColumns(matrix: Matrix, complement: boolean): Qr {
  const { r, reflectors } = householderReduction(matrix);
  const k = reflectors.length;
  const start = complement ? k : 0;
  const length = complement ? matrix.length - k : k;
  const q = timesReflectors(
    matrix.map((_, i) => Array.from({ length }, (_cell, j) => (i === start + j ? 1 : 0))),
    reflectors,
  );
  return { q, r: r.slice(0, k) };
}

/** Reduced QR as numpy.linalg.qr(A), with the first min(rows, columns) columns of Q. */
export function qrFactorization(matrix: Matrix): Qr {
  return qrColumns(matrix, false);
}

/** The remaining columns of Q, spanning the orthogonal complement of independent input columns. */
export function orthogonalComplement(matrix: Matrix): Matrix {
  return qrColumns(matrix, true).q;
}

/** R of A = Q·R and a map z ↦ Q·z, z one entry per row of R: the reflectors applied to (z, 0, …, 0), so Q is never
 *  formed and a long A costs time linear in its rows. */
export function qrWithProduct(matrix: Matrix): { r: Matrix; timesQ: (z: readonly number[]) => number[] } {
  const { r, reflectors } = householderReduction(matrix);
  const timesQ = (z: readonly number[]): number[] =>
    timesReflectors(
      matrix.map((_, at) => [z[at] ?? 0]),
      reflectors,
    ).map(([value]) => value ?? 0);
  return { r: r.slice(0, reflectors.length), timesQ };
}

/** R of A = Q·R and Qᵀ·ys, by the reflectors qrFactorization uses applied to [A | ys]; Q itself is never formed,
 *  so a tall A costs time linear in its rows. Before each reflector the row with the column's largest entry is swapped
 *  to the top (Powell and Reid's row pivoting): a reflector led by a small entry would subtract a multiple of one ys
 *  entry from another and lose a small one beside a large one. Reordering equations leaves least squares unchanged. */
export function qrReduction(matrix: Matrix, ys: readonly number[]): { r: Matrix; qty: number[] } {
  const width = matrix[0]?.length ?? 0;
  const k = Math.min(matrix.length, width);
  const augmented = matrix.map((row, at) => [...row, ys[at] ?? 0]);
  Array.from({ length: k }, (_, j) => j).forEach((j) => {
    const pivot = pivotRow(augmented, j);
    [augmented[j], augmented[pivot]] = [augmented[pivot] ?? [], augmented[j] ?? []];
    const reflector = reflectorOf(augmented.slice(j).map((row) => row[j] ?? 0));
    reflectRows(augmented, reflector, j, j);
    augmented.slice(j).forEach((row, i) => (row[j] = i === 0 ? reflector.beta : 0));
  });
  const top = augmented.slice(0, k);
  return { r: top.map((row) => row.slice(0, width)), qty: top.map((row) => row[width] ?? 0) };
}

/** The row at or below `k` whose entry in column k has the largest magnitude, the first of ties (idamax). */
const pivotRow = (a: Matrix, k: number): number =>
  a.slice(k).reduce((best, row, offset) => (Math.abs(row[k] ?? 0) > Math.abs(a[best]?.[k] ?? 0) ? k + offset : best), k);

/** One column of getrf's elimination: swap in the pivot row, then each row below takes its multiple of it. */
function eliminate(a: Matrix, order: number[], k: number): void {
  const pivot = pivotRow(a, k);
  [a, order].forEach((items: unknown[]) => {
    const held = items[k];
    items[k] = items[pivot];
    items[pivot] = held;
  });
  const head = a[k] ?? [];
  const pivotValue = head[k] ?? 0;
  if (pivotValue === 0) return;
  a.slice(k + 1).forEach((row) => {
    const factor = (row[k] ?? 0) / pivotValue;
    row[k] = factor;
    row.forEach((value, col) => {
      if (col > k) row[col] = value - factor * (head[col] ?? 0);
    });
  });
}

/** scipy.linalg.lu(A): A = P·L·U by partial pivoting; a zero pivot column is passed over, as getrf does. */
export function luFactorization(matrix: Matrix): Lu {
  const a = matrix.map((row) => [...row]);
  const order = a.map((_, index) => index);
  const k = Math.min(a.length, a[0]?.length ?? 0);
  Array.from({ length: k }, (_, column) => eliminate(a, order, column));
  const l = a.map((row, i) => Array.from({ length: k }, (_, j) => (j < i ? (row[j] ?? 0) : j === i ? 1 : 0)));
  const u = a.slice(0, k).map((row, i) => row.map((value, j) => (j >= i ? value : 0)));
  const p = transpose(order.map((source) => identity(a.length)[source] ?? []));
  return { p, l, u };
}
