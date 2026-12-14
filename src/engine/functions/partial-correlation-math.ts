/**
 * PARTIAL.CORREL's rules: the correlation of x and y with covariates held fixed, as pingouin's partial_corr.
 * r is the correlation of x's and y's residuals from the least-squares fit on an intercept and the covariates,
 * which is the partial correlation pingouin reads off the inverse covariance matrix.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { withoutNegativeZero } from "../negativeZero";
import { correlation } from "./analysis-math";
import { correlationTail } from "./correlation-tests-math";
import { averageRanks } from "./descriptive-math";
import { exactResidual } from "./exact-residual-math";
import { fisherInterval, type CorrelationInterval } from "./fisher-interval-math";
import { leastSquaresSolution } from "./least-squares-solve-math";
import type { Matrix } from "./matrix-math";
import { matrixRank } from "./matrix-norm-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

export type PartialMethod = "pearson" | "spearman";
export const PARTIAL_METHODS: readonly PartialMethod[] = ["pearson", "spearman"];

export interface PartialCorrelation {
  n: number;
  r: number;
  /** pingouin's 95% interval, for Pearson only. */
  interval: CorrelationInterval | undefined;
  p: number;
}

// x and y themselves; the other columns of a row are its covariates.
const OWN_COLUMNS = 2;
const PARTIAL_CONFIDENCE = 0.95;
export const PARTIAL_HEADER: readonly CellValue[] = ["n", "r", "lower", "upper", "pval"];

const columnsOf = (rows: readonly (readonly number[])[], width: number): number[][] =>
  Array.from({ length: width }, (_, column) => rows.map((row) => row[column] ?? 0));

const varies = (column: readonly number[]): boolean => column.some((value) => value !== column[0]);

// A column's offset is the intercept's business: centred, a covariate far from 0 keeps its own direction
// under the solver's rank cut-off instead of reading as a multiple of the intercept. Any centre serves, the
// intercept being in the design; halving before adding keeps the midpoint and each difference finite.
const centred = (column: readonly number[]): number[] => {
  const [low, high] = column.reduce(([least, most], value) => [Math.min(least, value), Math.max(most, value)], [Infinity, -Infinity]);
  const middle = low / 2 + high / 2;
  return column.map((value) => value - middle);
};

// Shifted by a power of two (exact) so its largest entry lies in [1, 2): no column's scale then decides its rank,
// and no fitted coefficient between columns of far different scales underflows or overflows. The partial
// correlation does not change with any column's scale, so nothing is shifted back.
const unitScaled = (column: readonly number[]): number[] => {
  const shift = scaleExponent(column);
  return column.map((value) => timesPowerOfTwo(value, -shift));
};

/** The columns' numerical rank, by numpy's matrix_rank cut-off. */
const rankOf = (columns: readonly (readonly number[])[]): number | SpreadsheetError =>
  matrixRank((columns[0] ?? []).map((_, row) => columns.map((column) => column[row] ?? 0)));

/** `values` (centred) less their least-squares fit on the design's columns, each entry rounded once; #DIV/0!
 *  when they add no direction to the design's, by the same cut-off, so that what is left is rounding alone. */
function residualsOn(designColumns: readonly (readonly number[])[], designRank: number, values: readonly number[]): number[] | SpreadsheetError {
  const rank = rankOf([...designColumns, values]);
  if (isSpreadsheetErrorValue(rank)) return rank;
  if (rank === designRank) return DIV_ZERO_ERROR;
  const design: Matrix = values.map((_, row) => designColumns.map((column) => column[row] ?? 0));
  const coefficients = leastSquaresSolution(design, values);
  return isSpreadsheetErrorValue(coefficients) ? coefficients : exactResidual(design, values, coefficients);
}

/** The partial correlation of rows [x, y, covariate…], each `width` numbers wide. Too few rows for its
 *  degrees of freedom, a column that never varies, or x or y within rounding of the covariates' span are #DIV/0!. */
export function partialCorrelation(rows: readonly (readonly number[])[], width: number, method: PartialMethod): PartialCorrelation | SpreadsheetError {
  const n = rows.length;
  const pairs = n - (width - OWN_COLUMNS);
  if (pairs - OWN_COLUMNS <= 0) return DIV_ZERO_ERROR;
  const columns = columnsOf(rows, width).map((column) => (method === "spearman" ? averageRanks(column) : column));
  if (!columns.every(varies)) return DIV_ZERO_ERROR;
  const [x = [], y = [], ...covariates] = columns.map((column) => unitScaled(centred(column)));
  const designColumns = [rows.map(() => 1), ...covariates];
  const designRank = rankOf(designColumns);
  if (isSpreadsheetErrorValue(designRank)) return designRank;
  const [xResiduals, yResiduals] = [residualsOn(designColumns, designRank, x), residualsOn(designColumns, designRank, y)];
  if (isSpreadsheetErrorValue(xResiduals)) return xResiduals;
  if (isSpreadsheetErrorValue(yResiduals)) return yResiduals;
  const r = correlation({ ys: yResiduals, xs: xResiduals });
  if (isSpreadsheetErrorValue(r)) return r;
  const interval = method === "pearson" ? fisherInterval(r, pairs, PARTIAL_CONFIDENCE, "two-sided") : undefined;
  return { n, r: withoutNegativeZero(r), interval, p: correlationTail(r, pairs) };
}

/** The header and the one row of values; Spearman's interval is blank. */
export function partialCorrelationTable({ n, r, interval, p }: PartialCorrelation): CellValue[][] {
  const [lower, upper]: CellValue[] = interval ?? ["", ""];
  return [[...PARTIAL_HEADER], [n, r, lower, upper, p]];
}
