/**
 * MKRON and MCOND give the Kronecker product and condition number as numpy.kron and numpy.linalg.cond do.
 * MNULL and MORTH give orthonormal bases for the null space and column space as scipy.linalg.null_space
 * and scipy.linalg.orth do. Pure functions over real matrices.
 */

import { fitsInSheet } from "../cellArray";
import { CALC_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { orthogonalComplement } from "./factorization-math";
import { transpose, withLeadingPositive } from "./linear-algebra-math";
import { finiteOrNum, identity, inverse, type Matrix } from "./matrix-math";
import { matrixNorm, type NormOrder } from "./matrix-norm-math";
import { singularValueDecomposition } from "./svd-math";

/** numpy.kron replaces each entry of A with that multiple of B. */
export function kroneckerProduct(a: Matrix, b: Matrix): Matrix | SpreadsheetError {
  const columns = (a[0]?.length ?? 0) * (b[0]?.length ?? 0);
  if (!fitsInSheet(a.length * b.length, columns)) return NUM_ERROR;
  return finiteOrNum(a.flatMap((left) => b.map((right) => left.flatMap((x) => right.map((y) => x * y)))));
}

/** Order 2 gives σmax/σmin and -2 gives σmin/σmax. Only a zero denominator makes the ratio undefined. */
function spectralCondition(a: Matrix, order: number): number | SpreadsheetError {
  const svd = singularValueDecomposition(a);
  if (isSpreadsheetErrorValue(svd)) return svd;
  const largest = svd.values[0] ?? 0;
  const smallest = svd.values.at(-1) ?? 0;
  return finiteOrNum(order === 2 ? largest / smallest : smallest / largest);
}

/** numpy.linalg.cond uses singular values for ±2 and the inverse for every other supported order. */
export function conditionNumber(a: Matrix, order: NormOrder): number | SpreadsheetError {
  if (typeof order === "number") {
    if (Math.abs(order) === 2) return spectralCondition(a, order);
    if (Math.abs(order) !== 1 && Math.abs(order) !== Number.POSITIVE_INFINITY) return VALUE_ERROR;
  }
  const inverted = inverse(a);
  if (isSpreadsheetErrorValue(inverted)) return inverted;
  const norm = matrixNorm(a, order);
  if (isSpreadsheetErrorValue(norm)) return norm;
  const inverseNorm = matrixNorm(inverted, order);
  return isSpreadsheetErrorValue(inverseNorm) ? inverseNorm : finiteOrNum(norm * inverseNorm);
}

/** Return an orthonormal basis perpendicular to the first rank right singular vectors. */
function nullBasis(v: Matrix, rank: number): Matrix | SpreadsheetError {
  if (rank === v.length) return CALC_ERROR;
  if (!fitsInSheet(v.length, v.length - rank)) return NUM_ERROR;
  if (rank === 0) return identity(v.length);
  // Wide A has only thin V. Completing its retained columns by QR gives the same
  // orthogonal complement as padding A with zero rows, without changing the SVD cutoff.
  const basis = v.length === v[0]?.length ? v.map((row) => row.slice(rank)) : orthogonalComplement(v.map((row) => row.slice(0, rank)));
  return transpose(transpose(basis).map(withLeadingPositive));
}

/** scipy.linalg.orth and null_space retain singular values strictly above rcond·σmax. */
export function subspaceBasis(a: Matrix, space: "range" | "null", rcond?: number): Matrix | SpreadsheetError {
  const columns = a[0]?.length ?? 0;
  const cutoff = rcond ?? Math.max(a.length, columns) * Number.EPSILON;
  if (cutoff < 0) return NUM_ERROR;
  if (a.every((row) => row.every((value) => value === 0))) {
    if (space === "range") return CALC_ERROR;
    return fitsInSheet(columns, columns) ? identity(columns) : NUM_ERROR;
  }
  const svd = singularValueDecomposition(a);
  if (isSpreadsheetErrorValue(svd)) return svd;
  const threshold = cutoff * (svd.values[0] ?? 0);
  const rank = svd.values.filter((value) => value > threshold).length;
  if (space === "null") return nullBasis(svd.v, rank);
  // MSVD already turns each left vector by its own leading sign.
  return rank === 0 ? CALC_ERROR : svd.u.map((row) => row.slice(0, rank));
}
