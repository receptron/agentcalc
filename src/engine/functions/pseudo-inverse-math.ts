/**
 * Least squares through the thin SVD, each singular value at or below rcond times the largest taken as zero:
 * the minimum-norm solution pinv(X)·y as statsmodels' OLS answers a rank-deficient design, MPINV's
 * pseudo-inverse as numpy.linalg.pinv computes it, and MLSTSQ's solution and rank as numpy.linalg.lstsq does.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { dot, transpose } from "./linear-algebra-math";
import { finiteOrNum, identity, type Matrix } from "./matrix-math";
import { singularValueDecomposition } from "./svd-math";

// statsmodels' pinv_extended default, and numpy.linalg.pinv's: singular values at or below this share of the largest count as zero.
const PINV_RCOND = 1e-15;

export interface LeastSquares {
  /** columns(A) × columns(B). */
  x: Matrix;
  /** The count of singular values above the cutoff. */
  rank: number;
}

/** V·(Uᵀ·B divided by σ above the cutoff, 0 at or below it), and the count above it; #NUM! when the SVD does
 *  not settle. */
function pseudoSolve(a: Matrix, b: Matrix, rcond: number): LeastSquares | SpreadsheetError {
  const svd = singularValueDecomposition(a);
  if (isSpreadsheetErrorValue(svd)) return svd;
  const cutoff = rcond * Math.max(0, ...svd.values);
  const bColumns = transpose(b);
  const projected = transpose(svd.u).map((uColumn, k) => {
    const value = svd.values[k] ?? 0;
    return bColumns.map((bColumn) => (value > cutoff ? dot(uColumn, bColumn) / value : 0));
  });
  const x = svd.v.map((vRow) =>
    bColumns.map((_, col) =>
      dot(
        vRow,
        projected.map((row) => row[col] ?? 0),
      ),
    ),
  );
  return { x, rank: svd.values.filter((value) => value > cutoff).length };
}

/** pinv(rows)·ys for a design of one row per observation, singular values at or below rcond times the
 *  largest taken as zero; #NUM! when the SVD does not settle. */
export function minimumNormSolution(rows: Matrix, ys: readonly number[], rcond = PINV_RCOND): number[] | SpreadsheetError {
  const solved = pseudoSolve(
    rows,
    ys.map((y) => [y]),
    rcond,
  );
  return isSpreadsheetErrorValue(solved) ? solved : solved.x.map((row) => row[0] ?? 0);
}

/** MPINV: the pseudo-inverse, columns × rows; rcond below 0 or an answer past the largest number is #NUM!. */
export function pseudoInverse(a: Matrix, rcond = PINV_RCOND): Matrix | SpreadsheetError {
  if (!(rcond >= 0)) return NUM_ERROR;
  const solved = pseudoSolve(a, identity(a.length), rcond);
  return isSpreadsheetErrorValue(solved) ? solved : finiteOrNum(solved.x);
}

/** MLSTSQ: x minimising ‖A·x − B‖ of least norm, and A's rank; B of another height is #VALUE!, rcond below 0
 *  or an answer past the largest number #NUM!; rcond left out is ε·max(rows, columns), numpy's default. */
export function leastSquares(a: Matrix, b: Matrix, rcond?: number): LeastSquares | SpreadsheetError {
  if (b.length !== a.length) return VALUE_ERROR;
  const cut = rcond ?? Number.EPSILON * Math.max(a.length, a[0]?.length ?? 0);
  if (!(cut >= 0)) return NUM_ERROR;
  const solved = pseudoSolve(a, b, cut);
  if (isSpreadsheetErrorValue(solved)) return solved;
  const x = finiteOrNum(solved.x);
  return isSpreadsheetErrorValue(x) ? x : { x, rank: solved.rank };
}
