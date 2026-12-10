/**
 * The Granger causality test as statsmodels' `grangercausalitytests` runs it: for each lag L, y on a
 * constant and its own L lags, then on those and x's L lags, both over the rows L lags leave, and the
 * F and chi-square tests of the residual sums of squares ("ssr_ftest", "ssr_chi2test"). Each test is
 * unchanged when y or x is multiplied by a constant, so each is first brought near 1 by a power of
 * two (pairScale.ts), which is exact. Pure.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper, fUpper } from "./distribution-families-math";
import { fitRegression } from "./linest-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { dot } from "./projection";

const HEADER = ["Lag", "F", "P-value", "df den", "df num", "Chi-square", "Chi-square P-value"];
// statsmodels refuses a joint fit whose residual share of the total sum of squares is below this.
const PERFECT_FIT_SHARE = Number.EPSILON;

interface LagFit {
  restrictedSsr: number;
  ssr: number;
  rows: number;
}

/** The series lagged by 1..lags, each over the rows from `lags` on. */
const lagged = (values: readonly number[], lags: number): number[][] =>
  Array.from({ length: lags }, (_, offset) => values.slice(lags - offset - 1, values.length - offset - 1));

const sumOfSquares = (values: readonly number[]): number => dot(values, values);
const isConstant = (values: readonly number[]): boolean => values.every((value) => value === values[0]);

/** Both regressions at one lag: #DIV/0! for a lagged column that never varies (statsmodels'
 *  InfeasibleTestError) or a joint fit that leaves (almost) nothing unexplained, and #NUM! for
 *  columns that cannot be told apart, as ADFULLER answers, where statsmodels' pseudo-inverse
 *  answers anyway with a rank its own rounding decides. */
function lagFit(y: readonly number[], x: readonly number[], lags: number): LagFit | SpreadsheetError {
  const ys = y.slice(lags);
  const [ownLags, crossLags] = [lagged(y, lags), lagged(x, lags)];
  if ([...ownLags, ...crossLags].some(isConstant)) return DIV_ZERO_ERROR;
  const restricted = fitRegression({ ys, columns: ownLags, byRows: false }, true);
  const joint = fitRegression({ ys, columns: [...ownLags, ...crossLags], byRows: false }, true);
  if (!joint.kept.every(Boolean)) return NUM_ERROR;
  const ssr = sumOfSquares(joint.residuals);
  const mean = ys.reduce((total, value) => total + value, 0) / ys.length;
  const totalSquares = sumOfSquares(ys.map((value) => value - mean));
  if (totalSquares === 0 || ssr === 0 || ssr / totalSquares < PERFECT_FIT_SHARE) return DIV_ZERO_ERROR;
  return { restrictedSsr: sumOfSquares(restricted.residuals), ssr, rows: ys.length };
}

/** One lag's row: the F test with its degrees of freedom, and the chi-square test. */
function lagRow(lags: number, { restrictedSsr, ssr, rows }: LagFit): number[] {
  const denominator = rows - 2 * lags - 1;
  const f = ((restrictedSsr - ssr) / ssr / lags) * denominator;
  const chiSquare = (rows * (restrictedSsr - ssr)) / ssr;
  return [lags, f, fUpper(f, lags, denominator), denominator, lags, chiSquare, chiSquareUpper(chiSquare, lags)];
}

/** GRANGER.TEST: a row per lag from 1 to `most` under a header. y and x of different lengths are
 *  #N/A; `most` must be a whole number from 1 with more than 3·most + 1 points (#NUM! otherwise). */
export function grangerCausality(y: readonly number[], x: readonly number[], most: number): CellValue[][] | SpreadsheetError {
  if (y.length !== x.length) return NA_ERROR;
  if (!Number.isInteger(most) || most < 1 || y.length <= 3 * most + 1) return NUM_ERROR;
  const [scaledY, scaledX] = [scaledBy(y, scaleExponent(y)), scaledBy(x, scaleExponent(x))];
  const fits = Array.from({ length: most }, (_, index) => lagFit(scaledY, scaledX, index + 1));
  const failed = fits.find(isSpreadsheetErrorValue);
  if (failed) return failed;
  return [HEADER, ...fits.flatMap((fit, index) => (isSpreadsheetErrorValue(fit) ? [] : [lagRow(index + 1, fit)]))];
}
