/**
 * FACTOR.ANALYSIS's rotations of a loadings matrix (variables × factors). Varimax maximises Kaiser's
 * criterion over orthogonal rotations, without row normalisation, as statsmodels' rotate_factors(…,
 * "varimax"); it is found by the SVD iteration scikit-learn's FactorAnalysis uses, run to convergence.
 * Promax is statsmodels' promax: a least-squares fit towards a target made from the varimax loadings, its
 * columns normalised so the factors keep unit variance.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { dot, transpose } from "./linear-algebra-math";
import { identity, inverse, multiply, type Matrix } from "./matrix-math";
import { singularValueDecomposition } from "./svd-math";

export const ROTATIONS = ["varimax", "promax", "none"] as const;
export type Rotation = (typeof ROTATIONS)[number];

// The varimax iteration stops once the criterion's bound changes by less than this share, either way.
const VARIMAX_TOLERANCE = 1e-12;
// Only a settled bound is answered: a slow, linear climb can pause at a saddle with a near-zero gradient before
// leaving it, so no earlier stopping signal is safe. Slow climbs on the multivariate test's loadings settle well inside this.
const MAX_VARIMAX_ITERATIONS = 10_000;
// The promax target is sign(v)·|v|^PROMAX_POWER, the power R's promax and SPSS use by default.
const PROMAX_POWER = 4;

/** Kaiser's varimax criterion of rotated loadings, as statsmodels' orthomax_objective with gamma 1 (which it
 *  minimises, so lower is better): −¼ Σⱼ (Σᵢ λᵢⱼ⁴ − (Σᵢ λᵢⱼ²)² / p). */
export function varimaxObjective(loadings: Matrix): number {
  const squares = transpose(loadings).map((column) => column.map((value) => value * value));
  const rows = loadings.length;
  return -squares.reduce((sum, column) => sum + dot(column, column) - column.reduce((total, value) => total + value, 0) ** 2 / rows, 0) / 4;
}

/** The gradient direction of the criterion at the rotated loadings Λ: Lᵀ(Λ³ − Λ·diag(Σᵢ λᵢⱼ²)/p). */
function criterionGradient(loadings: Matrix, rotated: Matrix): Matrix | SpreadsheetError {
  const columnSquares = transpose(rotated).map((column) => dot(column, column) / rotated.length);
  const target = rotated.map((row) => row.map((value, col) => value ** 3 - value * (columnSquares[col] ?? 0)));
  return multiply(transpose(loadings), target);
}

/** Whether the iteration has settled: the bound moved by less than VARIMAX_TOLERANCE of itself. The bound
 *  is not monotone, so a fall is a change to keep iterating through, not convergence; the first step never settles. */
export const hasSettled = (previous: number, bound: number): boolean => previous > 0 && Math.abs(bound - previous) <= previous * VARIMAX_TOLERANCE;

interface VarimaxState {
  rotation: Matrix;
  bound: number;
  settled: boolean;
  failed: boolean;
}

/** One step: the orthogonal matrix U·Vᵀ nearest the gradient direction, and the sum of its singular values. */
function varimaxStep(loadings: Matrix, state: VarimaxState): void {
  const rotated = multiply(loadings, state.rotation);
  const gradient = isSpreadsheetErrorValue(rotated) ? rotated : criterionGradient(loadings, rotated);
  const svd = isSpreadsheetErrorValue(gradient) ? gradient : singularValueDecomposition(gradient);
  const rotation = isSpreadsheetErrorValue(svd) ? svd : multiply(svd.u, transpose(svd.v));
  if (isSpreadsheetErrorValue(svd) || isSpreadsheetErrorValue(rotation)) {
    state.failed = true;
    return;
  }
  const bound = svd.values.reduce((sum, value) => sum + value, 0);
  state.settled = hasSettled(state.bound, bound);
  Object.assign(state, { rotation, bound });
}

/** The varimax rotation of the loadings; #NUM! when the iteration does not settle. */
export function varimax(loadings: Matrix): Matrix | SpreadsheetError {
  const factors = loadings[0]?.length ?? 0;
  if (factors < 2) return loadings;
  const state: VarimaxState = { rotation: identity(factors), bound: 0, settled: false, failed: false };
  Array.from({ length: MAX_VARIMAX_ITERATIONS }).some(() => {
    varimaxStep(loadings, state);
    return state.settled || state.failed;
  });
  return state.settled ? multiply(loadings, state.rotation) : NUM_ERROR;
}

/** The next step of a chain of matrix operations, an error passed on. */
const then = (value: Matrix | SpreadsheetError, next: (matrix: Matrix) => Matrix | SpreadsheetError): Matrix | SpreadsheetError =>
  isSpreadsheetErrorValue(value) ? value : next(value);

/** S = (AᵀA)⁻¹AᵀH: the least-squares map of the loadings A onto the target H. */
const procrustes = (loadings: Matrix, target: Matrix): Matrix | SpreadsheetError =>
  then(then(multiply(transpose(loadings), loadings), inverse), (normal) => then(multiply(normal, transpose(loadings)), (map) => multiply(map, target)));

/** T = ((S·D)⁻¹)ᵀ with D = diag(√diag((SᵀS)⁻¹)), so each rotated factor keeps unit variance. */
function normalisedRotation(fit: Matrix): Matrix | SpreadsheetError {
  const normal = then(multiply(transpose(fit), fit), inverse);
  if (isSpreadsheetErrorValue(normal)) return normal;
  const scaled = fit.map((row) => row.map((value, col) => value * Math.sqrt(normal[col]?.[col] ?? 0)));
  return then(inverse(scaled), transpose);
}

/** statsmodels' promax towards sign(v)·|v|^PROMAX_POWER of the varimax loadings v: A·T. */
export function promax(loadings: Matrix): Matrix | SpreadsheetError {
  const rotated = varimax(loadings);
  if (isSpreadsheetErrorValue(rotated)) return rotated;
  const target = rotated.map((row) => row.map((value) => Math.sign(value) * Math.abs(value) ** PROMAX_POWER));
  return then(then(procrustes(loadings, target), normalisedRotation), (rotation) => multiply(loadings, rotation));
}
