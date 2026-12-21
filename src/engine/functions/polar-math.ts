/**
 * MPOLAR: the polar decomposition as scipy.linalg.polar(A, side) answers it, from the thin singular value
 * decomposition A = W·S·Vᵀ (svd-math.ts): U = W·Vᵀ, with P = V·S·Vᵀ for side "right" (A = U·P) or W·S·Wᵀ for
 * side "left" (A = P·U). P is unique; U is unique only when A has full rank. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { transpose } from "./linear-algebra-math";
import { finiteOrNum, multiply, type Matrix } from "./matrix-math";
import { singularValueDecomposition } from "./svd-math";

export const POLAR_SIDES = ["right", "left"] as const;
export type PolarSide = (typeof POLAR_SIDES)[number];

export interface Polar {
  /** rows × columns, its columns orthonormal (its rows when A is wider than tall). */
  u: Matrix;
  /** Symmetric positive semi-definite: columns × columns for "right", rows × rows for "left". */
  p: Matrix;
}

/** B·diag(s)·Bᵀ. */
const scaledGram = (b: Matrix, s: readonly number[]): Matrix =>
  b.map((rowI) => b.map((rowJ) => rowI.reduce((sum, value, k) => sum + value * (s[k] ?? 0) * (rowJ[k] ?? 0), 0)));

/** scipy.linalg.polar(A, side); #NUM! when the decomposition does not settle or an entry is not finite. */
export function polarDecomposition(matrix: Matrix, side: PolarSide): Polar | SpreadsheetError {
  const svd = singularValueDecomposition(matrix);
  if (isSpreadsheetErrorValue(svd)) return svd;
  const u = multiply(svd.u, transpose(svd.v));
  if (isSpreadsheetErrorValue(u)) return u;
  const p = finiteOrNum(scaledGram(side === "right" ? svd.v : svd.u, svd.values));
  if (isSpreadsheetErrorValue(p)) return p;
  return u.flat().every(Number.isFinite) ? { u, p } : NUM_ERROR;
}
