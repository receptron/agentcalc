/**
 * The minimum-norm least-squares solution pinv(X)·y, as statsmodels' OLS answers a rank-deficient design: by
 * the thin SVD, with each singular value at or below rcond times the largest taken as zero.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { dot, transpose } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { singularValueDecomposition } from "./svd-math";

// statsmodels' pinv_extended default: singular values at or below this share of the largest count as zero.
const PINV_RCOND = 1e-15;

/** pinv(rows)·ys for a design of one row per observation, singular values at or below rcond times the
 *  largest taken as zero; #NUM! when the SVD does not settle. */
export function minimumNormSolution(rows: Matrix, ys: readonly number[], rcond = PINV_RCOND): number[] | SpreadsheetError {
  const svd = singularValueDecomposition(rows);
  if (isSpreadsheetErrorValue(svd)) return svd;
  const cutoff = rcond * Math.max(0, ...svd.values);
  const uColumns = transpose(svd.u);
  const weights = svd.values.map((value, index) => (value > cutoff ? dot(uColumns[index] ?? [], ys) / value : 0));
  return svd.v.map((vRow) => dot(vRow, weights));
}
