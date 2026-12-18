/**
 * A symmetric matrix B kept as LDLᵀ factors (L unit lower triangular, D diagonal) and changed by rank-one terms σ·z·zᵀ
 * with Fletcher and Powell's composite-t method, as Kraft's SLSQP (scipy's slsqp.c, `ldl_update`) keeps its BFGS matrix.
 * Where B is steep along one direction and shallow across it, the shallow curvature lives in D, not in the last bits of
 * B's entries, so a step solved from the factors keeps it. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { symmetricPart } from "./linear-algebra-math";
import { identity, type Matrix } from "./matrix-math";

export interface LdlFactor {
  /** L: ones on the diagonal; only the entries below it are read. */
  lower: Matrix;
  diagonal: number[];
}

// Fletcher and Powell's switch between the two forms of the composite-t step, as slsqp.c takes it.
const COMPOSITE_T_SWITCH = 4;

const indicesOf = (size: number): number[] => Array.from({ length: size }, (_, index) => index);
const below = (size: number, i: number): number[] => indicesOf(size).filter((j) => j > i);
const entry = (lower: Matrix, row: number, column: number): number => (row === column ? 1 : (lower[row]?.[column] ?? 0));

export const identityFactor = (size: number): LdlFactor => ({ lower: identity(size), diagonal: indicesOf(size).map(() => 1) });

/** B·x = L·(D·(Lᵀ·x)). */
export function factorTimes(factor: LdlFactor, x: readonly number[]): number[] {
  const size = x.length;
  const transposed = indicesOf(size).map((i) => below(size, i).reduce((sum, j) => sum + entry(factor.lower, j, i) * (x[j] ?? 0), x[i] ?? 0));
  const scaled = transposed.map((value, i) => value * (factor.diagonal[i] ?? 0));
  return indicesOf(size).map((i) => indicesOf(i).reduce((sum, j) => sum + entry(factor.lower, i, j) * (scaled[j] ?? 0), scaled[i] ?? 0));
}

/** B's diagonal: B_kk = D_k + Σ_{i<k} L_ki²·D_i. */
export const factorDiagonal = (factor: LdlFactor): number[] =>
  factor.diagonal.map((value, k) => indicesOf(k).reduce((sum, i) => sum + entry(factor.lower, k, i) ** 2 * (factor.diagonal[i] ?? 0), value));

/** C = L·√D, with C·Cᵀ = B; #NUM! where a pivot of D is not positive (B is not positive definite). */
export function choleskyLower(factor: LdlFactor): Matrix | SpreadsheetError {
  if (!factor.diagonal.every((value) => value > 0 && Number.isFinite(value))) return NUM_ERROR;
  const roots = factor.diagonal.map(Math.sqrt);
  return factor.diagonal.map((_, i) => factor.diagonal.map((__, j) => (j > i ? 0 : entry(factor.lower, i, j) * (roots[j] ?? 0))));
}

/** The LDLᵀ factors of a symmetric matrix, by elimination without pivoting: #VALUE! for one that is not symmetric,
 *  #NUM! where a pivot is 0 or not finite. */
export function ldlFactored(matrix: Matrix): LdlFactor | SpreadsheetError {
  if (matrix.length === 0) return identityFactor(0);
  const symmetric = symmetricPart(matrix);
  if (isSpreadsheetErrorValue(symmetric)) return symmetric;
  const lower = identity(symmetric.length);
  const diagonal: number[] = [];
  const pivotsHold = symmetric.every((row, j) => {
    const pivot = indicesOf(j).reduce((sum, k) => sum - (lower[j]?.[k] ?? 0) ** 2 * (diagonal[k] ?? 0), row[j] ?? 0);
    diagonal.push(pivot);
    if (!(pivot !== 0 && Number.isFinite(pivot))) return false;
    below(symmetric.length, j).forEach((i) => {
      const shared = indicesOf(j).reduce((sum, k) => sum + (lower[i]?.[k] ?? 0) * (lower[j]?.[k] ?? 0) * (diagonal[k] ?? 0), 0);
      (lower[i] ?? [])[j] = ((symmetric[i]?.[j] ?? 0) - shared) / pivot;
    });
    return true;
  });
  return pivotsHold ? { lower, diagonal } : NUM_ERROR;
}

/** The working vector and starting t of a negative update (slsqp.c's first two loops). */
function negativeStart(lower: Matrix, diagonal: number[], z: readonly number[], sigma: number): { t: number; w: number[] } {
  const w = [...z];
  const forward = w.reduce((t, _, i) => {
    const v = w[i] ?? 0;
    below(w.length, i).forEach((j) => {
      w[j] = (w[j] ?? 0) - v * entry(lower, j, i);
    });
    return t + (v * v) / (diagonal[i] ?? 0);
  }, 1 / sigma);
  const start = forward >= 0 ? Number.EPSILON / sigma : forward;
  const t = [...indicesOf(w.length)].reverse().reduce((carried, j) => {
    const u = w[j] ?? 0;
    w[j] = carried;
    return carried - (u * u) / (diagonal[j] ?? 0);
  }, start);
  return { t, w };
}

/** Column i of the composite-t step: z's later entries and L's column i, in the form slsqp.c picks by alpha. */
function stepColumn(lower: Matrix, z: number[], i: number, step: { v: number; beta: number; alpha: number; gamma: number }): void {
  below(z.length, i).forEach((j) => {
    const row = lower[j] ?? [];
    if (step.alpha <= COMPOSITE_T_SWITCH) {
      z[j] = (z[j] ?? 0) - step.v * (row[i] ?? 0);
      row[i] = (row[i] ?? 0) + step.beta * (z[j] ?? 0);
      return;
    }
    const u = row[i] ?? 0;
    row[i] = step.gamma * u + step.beta * (z[j] ?? 0);
    z[j] = (z[j] ?? 0) - step.v * u;
  });
}

/** The factors of B + σ·z·zᵀ (σ = 0 leaves them). For σ < 0 the result stays positive definite as slsqp.c keeps it. */
export function rankOneUpdated(factor: LdlFactor, z: readonly number[], sigma: number): LdlFactor {
  if (sigma === 0) return factor;
  const lower = factor.lower.map((row) => [...row]);
  const diagonal = [...factor.diagonal];
  const work = [...z];
  const start = sigma > 0 ? { t: 1 / sigma, w: [] } : negativeStart(lower, diagonal, z, sigma);
  indicesOf(work.length).reduce((t, i) => {
    const v = work[i] ?? 0;
    const delta = v / (diagonal[i] ?? 0);
    const tp = sigma < 0 ? (start.w[i] ?? 0) : t + delta * v;
    const alpha = tp / t;
    diagonal[i] = alpha * (diagonal[i] ?? 0);
    stepColumn(lower, work, i, { v, beta: delta / tp, alpha, gamma: t / tp });
    return tp;
  }, start.t);
  return { lower, diagonal };
}
