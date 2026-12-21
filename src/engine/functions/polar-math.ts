/**
 * MPOLAR: the polar decomposition as scipy.linalg.polar(A, side) answers it, from the singular value decomposition
 * of a tall A (svd-math.ts; a wide A is worked as its transpose with the other side): A·V = W·S, U = W·Vᵀ, and
 * P = V·S·Vᵀ for side "right" (A = U·P) or W·S·Wᵀ for side "left" (A = P·U). W's columns are the images A·vⱼ, each
 * brought to its own scale, made orthonormal in σ's order, and completed by a coordinate vector where nothing of an
 * image is left, so U has orthonormal columns at any rank. P is unique; U only when A has full rank. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import { dot, euclidean, shiftedMatrix, transpose } from "./linear-algebra-math";
import { finiteOrNum, multiply, type Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { rightSingularVectors } from "./svd-math";

export const POLAR_SIDES = ["right", "left"] as const;
export type PolarSide = (typeof POLAR_SIDES)[number];

// A column whose part off the columns before it is within rounding of its length has no direction of its own.
const DEPENDENT_SHARE = 64 * Number.EPSILON;
// Projecting twice keeps a vector orthogonal to working precision when this much of it is left off the basis.
const SAFE_RESIDUAL = 0.5;
const PROJECTIONS = 2;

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

/** `vector` less its projections on the orthonormal `basis`, twice over. */
const offBasis = (vector: readonly number[], basis: readonly number[][]): number[] =>
  Array.from({ length: PROJECTIONS }).reduce<number[]>(
    (current) =>
      basis.reduce((remaining, unit) => {
        const along = dot(unit, remaining);
        return remaining.map((value, i) => value - along * (unit[i] ?? 0));
      }, current),
    [...vector],
  );

/** A unit vector orthogonal to `basis`: the first coordinate vector with half of itself off the basis, else the one with
 *  the most, by 1 − Σ b², then projected. Only that one is projected, so a long column costs its length times the basis. */
function completion(basis: readonly number[][], length: number): number[] {
  const offShares = Array.from({ length }, (_, index) => 1 - basis.reduce((sum, unit) => sum + (unit[index] ?? 0) ** 2, 0));
  const safe = offShares.findIndex((share) => share >= SAFE_RESIDUAL);
  const index = safe >= 0 ? safe : offShares.reduce((best, share, at) => (share > (offShares[best] ?? -Infinity) ? at : best), 0);
  const remaining = offBasis(
    Array.from({ length }, (_, at) => (at === index ? 1 : 0)),
    basis,
  );
  const size = euclidean(remaining);
  return remaining.map((value) => value / size);
}

/** `column` shifted by a power of two to bring its largest entry into [1, 2), so no residual of it underflows. */
const ownScale = (column: readonly number[]): number[] => {
  const exponent = scaleExponent(column);
  return column.map((value) => timesPowerOfTwo(value, -exponent));
};

/** `columns` made orthonormal in order, twice-projected; one with no direction of its own completed instead. */
const orthonormalColumns = (columns: Matrix, length: number): Matrix =>
  columns.reduce<Matrix>((basis, column) => {
    const scaled = ownScale(column);
    const remaining = offBasis(scaled, basis);
    const size = euclidean(remaining);
    return [...basis, size > DEPENDENT_SHARE * euclidean(scaled) ? remaining.map((value) => value / size) : completion(basis, length)];
  }, []);

/** The columns of A·V from A shifted into [1, 2) where that shift is up (exact), else each from A itself unless that
 *  overflows, then from the shifted A. */
function images(a: Matrix, v: Matrix): Matrix | SpreadsheetError {
  const exponent = scaleExponent(a.flat());
  const shifted = multiply(shiftedMatrix(a, -exponent), v);
  const plain = exponent < 0 ? shifted : multiply(a, v);
  if (isSpreadsheetErrorValue(plain) || isSpreadsheetErrorValue(shifted)) return NUM_ERROR;
  const [plainColumns, shiftedColumns] = [transpose(plain), transpose(shifted)];
  return plainColumns.map((column, j) => (column.every(Number.isFinite) ? column : (shiftedColumns[j] ?? column)));
}

/** The polar decomposition of a tall A. */
function tallPolar(a: Matrix, side: PolarSide): Polar | SpreadsheetError {
  const svd = rightSingularVectors(a);
  if (svd === null) return NUM_ERROR;
  const imageColumns = images(a, svd.v);
  if (isSpreadsheetErrorValue(imageColumns)) return imageColumns;
  const w = transpose(orthonormalColumns(imageColumns, a.length));
  const product = multiply(w, transpose(svd.v));
  const u = isSpreadsheetErrorValue(product) ? product : finiteOrNum(product);
  const valuesFinite = svd.shiftedValues.every((value) => Number.isFinite(timesPowerOfTwo(value, svd.exponent)));
  const p = (): Matrix | SpreadsheetError =>
    valuesFinite ? finiteOrNum(shiftedMatrix(scaledGram(side === "right" ? svd.v : w, svd.shiftedValues), svd.exponent)) : NUM_ERROR;
  return isSpreadsheetErrorValue(u) ? u : { u, p };
}

/** scipy.linalg.polar(A, side); #NUM! when the decomposition does not settle or an entry of U is not finite (P's
 *  is judged when P is built). */
export function polarDecomposition(matrix: Matrix, side: PolarSide): Polar | SpreadsheetError {
  if (matrix.length >= (matrix[0]?.length ?? 0)) return tallPolar(matrix, side);
  const flipped = tallPolar(transpose(matrix), side === "right" ? "left" : "right");
  return isSpreadsheetErrorValue(flipped) ? flipped : { u: transpose(flipped.u), p: flipped.p };
}
