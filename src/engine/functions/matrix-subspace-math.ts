/**
 * MKRON and MCOND give the Kronecker product and condition number as numpy.kron and numpy.linalg.cond do.
 * MNULL and MORTH give orthonormal bases for the null space and column space as scipy.linalg.null_space
 * and scipy.linalg.orth do. Pure functions over real matrices.
 */

import { fitsInSheet } from "../cellArray";
import { CALC_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import { orthogonalComplement, qrFactorization } from "./factorization-math";
import { shiftedMatrix, transpose, withLeadingPositive } from "./linear-algebra-math";
import { finiteOrNum, identity, inverse, NUMPY_VERDICT, refusedAsNumpy, type Matrix } from "./matrix-math";
import { matrixNorm, type NormOrder } from "./matrix-norm-math";
import { singularValueDecomposition, singularValues } from "./svd-math";

/** numpy.kron replaces each entry of A with that multiple of B. */
export function kroneckerProduct(a: Matrix, b: Matrix): Matrix | SpreadsheetError {
  const columns = (a[0]?.length ?? 0) * (b[0]?.length ?? 0);
  if (!fitsInSheet(a.length * b.length, columns)) return NUM_ERROR;
  return finiteOrNum(a.flatMap((left) => b.map((right) => left.flatMap((x) => right.map((y) => x * y)))));
}

// Ratios and bases are scale invariant. Avoid restoring singular values or inverting
// entries at the original scale, where either operation can overflow.
const normalized = (a: Matrix): Matrix => shiftedMatrix(a, -scaleExponent(a.flat()));

/** The power of two halfway, in exponent, between the largest and smallest nonzero magnitudes. */
function centredExponent(values: readonly number[]): number {
  const magnitudes = values.map(Math.abs).filter((value) => value > 0);
  if (magnitudes.length === 0) return 0;
  const largest = magnitudes.reduce((high, value) => Math.max(high, value));
  const smallest = magnitudes.reduce((low, value) => Math.min(low, value));
  return Math.floor((Math.log2(largest) + Math.log2(smallest)) / 2);
}

// Half the exponent range: the largest entry stays at or below 2^512, so elimination cannot overflow.
const HEADROOM_EXPONENT = 512;

// Both A and its inverse must stay in range, so centre A's magnitudes on 1 rather than its largest.
const centred = (a: Matrix): Matrix => {
  const values = a.flat();
  return shiftedMatrix(a, -Math.max(centredExponent(values), scaleExponent(values) - HEADROOM_EXPONENT));
};

/** Order 2 gives σmax/σmin and -2 gives σmin/σmax. Only a zero denominator makes the ratio undefined. */
function spectralCondition(a: Matrix, order: number): number | SpreadsheetError {
  const values = singularValues(a);
  if (isSpreadsheetErrorValue(values)) return values;
  const largest = values[0] ?? 0;
  const smallest = values.at(-1) ?? 0;
  return finiteOrNum(order === 2 ? largest / smallest : smallest / largest);
}

/** numpy.linalg.cond uses singular values for ±2 and the inverse for every other supported order. */
export function conditionNumber(matrix: Matrix, order: NormOrder): number | SpreadsheetError {
  if (typeof order === "number") {
    if (Math.abs(order) === 2) return spectralCondition(normalized(matrix), order);
    if (Math.abs(order) !== 1 && Math.abs(order) !== Number.POSITIVE_INFINITY) return VALUE_ERROR;
  }
  if (refusedAsNumpy(matrix, NUMPY_VERDICT)) return NUM_ERROR;
  // No single scale keeps every input and its inverse in range: the input's own scale first, then centred.
  const atInputScale = normCondition(matrix, order);
  return isSpreadsheetErrorValue(atInputScale) ? normCondition(centred(matrix), order) : atInputScale;
}

/** MNORM(A, p)·MNORM(A⁻¹, p) for a norm order other than ±2. */
function normCondition(a: Matrix, order: NormOrder): number | SpreadsheetError {
  const inverted = inverse(a);
  if (isSpreadsheetErrorValue(inverted)) return inverted;
  const norm = matrixNorm(a, order);
  if (isSpreadsheetErrorValue(norm)) return norm;
  const inverseNorm = matrixNorm(inverted, order);
  return isSpreadsheetErrorValue(inverseNorm) ? inverseNorm : finiteOrNum(norm * inverseNorm);
}

/** Return an orthonormal basis perpendicular to the first rank right singular vectors. */
function nullBasis(v: Matrix, rank: number, resolved: number): Matrix | SpreadsheetError {
  if (rank === v.length) return CALC_ERROR;
  if (!fitsInSheet(v.length, v.length - rank)) return NUM_ERROR;
  if (v.length === v[0]?.length) return v.map((row) => row.slice(rank));
  // Wide A has only thin V. Keep resolved vectors discarded by rcond in
  // singular-value order, then complete the remaining zero space by QR.
  const columns = v.map((row) => row.slice(0, resolved));
  const zeros = orthogonalComplement(columns);
  if (rank === resolved) return zeros;
  const { q } = qrFactorization(columns);
  return q.map((row, i) => [...row.slice(rank), ...(zeros[i] ?? [])]);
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
  const svd = singularValueDecomposition(normalized(a));
  if (isSpreadsheetErrorValue(svd)) return svd;
  // At or below this floor a left vector can be a completion rather than a direction the matrix determines.
  const threshold = Math.max(cutoff, Number.EPSILON) * (svd.values[0] ?? 0);
  const rank = svd.values.filter((value) => value > threshold).length;
  if (space === "range" && rank === 0) return CALC_ERROR;
  // Values at or below σmax·ε can be rounding, so only those above it count as resolved for the null basis.
  const resolved = svd.values.filter((value) => value > Number.EPSILON * (svd.values[0] ?? 0)).length;
  const basis = space === "null" ? nullBasis(svd.v, rank, resolved) : qrFactorization(svd.u.map((row) => row.slice(0, rank))).q;
  return isSpreadsheetErrorValue(basis) ? basis : transpose(transpose(basis).map(withLeadingPositive));
}
