/**
 * MPOLAR: the polar decomposition as scipy.linalg.polar(A, side) answers it, from the singular value decomposition
 * of a tall A (svd-math.ts; a wide A is worked as its transpose with the other side): A·V = W·S, U = W·Vᵀ, and
 * P = V·S·Vᵀ for side "right" (A = U·P) or W·S·Wᵀ for side "left" (A = P·U). W's columns are A·vⱼ made orthonormal
 * in σ's order, each completed to a unit vector when nothing of it is left, so U has orthonormal columns at any rank.
 * P is unique; U only when A has full rank. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import { euclidean, shiftedMatrix, transpose } from "./linear-algebra-math";
import { finiteOrNum, multiply, type Matrix } from "./matrix-math";
import { completion, residual, singularValueDecomposition } from "./svd-math";

export const POLAR_SIDES = ["right", "left"] as const;
export type PolarSide = (typeof POLAR_SIDES)[number];

// A column of A·V whose part off the columns before it is within rounding of its length has no direction of its own.
const DEPENDENT_SHARE = 64 * Number.EPSILON;

export interface Polar {
  /** rows × columns, its columns orthonormal (its rows when A is wider than tall). */
  u: Matrix;
  /** Symmetric positive semi-definite: columns × columns for "right", rows × rows for "left"; built when asked for. */
  p: () => Matrix | SpreadsheetError;
}

/** The side P is on: columns × columns for "right", rows × rows for "left". */
export const positiveFactorSide = (rows: number, columns: number, side: PolarSide): number => (side === "right" ? columns : rows);

/** B·diag(s)·Bᵀ. */
const scaledGram = (b: Matrix, s: readonly number[]): Matrix =>
  b.map((rowI) => b.map((rowJ) => rowI.reduce((sum, value, k) => sum + value * (s[k] ?? 0) * (rowJ[k] ?? 0), 0)));

/** `columns` made orthonormal in order, twice-projected; one with no direction of its own completed instead. */
const orthonormalColumns = (columns: Matrix, length: number): Matrix =>
  columns.reduce<Matrix>((basis, column) => {
    const remaining = residual(column, basis);
    const size = euclidean(remaining);
    return [...basis, size > DEPENDENT_SHARE * euclidean(column) ? remaining.map((value) => value / size) : completion(basis, length)];
  }, []);

/** The polar decomposition of a tall A. */
function tallPolar(a: Matrix, side: PolarSide): Polar | SpreadsheetError {
  const svd = singularValueDecomposition(a);
  if (isSpreadsheetErrorValue(svd)) return svd;
  // A·V on A brought into [1, 2) by a power of two, so a column's image cannot overflow; only its direction is used.
  const images = multiply(shiftedMatrix(a, -scaleExponent(a.flat())), svd.v);
  if (isSpreadsheetErrorValue(images)) return images;
  const w = transpose(orthonormalColumns(transpose(images), a.length));
  const product = multiply(w, transpose(svd.v));
  const u = isSpreadsheetErrorValue(product) ? product : finiteOrNum(product);
  return isSpreadsheetErrorValue(u) ? u : { u, p: () => finiteOrNum(scaledGram(side === "right" ? svd.v : w, svd.values)) };
}

/** scipy.linalg.polar(A, side); #NUM! when the decomposition does not settle or an entry is not finite. */
export function polarDecomposition(matrix: Matrix, side: PolarSide): Polar | SpreadsheetError {
  if (matrix.length >= (matrix[0]?.length ?? 0)) return tallPolar(matrix, side);
  const flipped = tallPolar(transpose(matrix), side === "right" ? "left" : "right");
  return isSpreadsheetErrorValue(flipped) ? flipped : { u: transpose(flipped.u), p: flipped.p };
}
