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

/** `values` less their least-squares fit on the design's columns, each entry rounded once. */
function residualsOn(design: Matrix, values: readonly number[]): number[] | SpreadsheetError {
  const coefficients = leastSquaresSolution(design, values);
  return isSpreadsheetErrorValue(coefficients) ? coefficients : exactResidual(design, values, coefficients);
}

/** The partial correlation of rows [x, y, covariate…], each `width` numbers wide. Too few rows for its
 *  degrees of freedom, a column that never varies, or residuals that are all 0 are #DIV/0!. */
export function partialCorrelation(rows: readonly (readonly number[])[], width: number, method: PartialMethod): PartialCorrelation | SpreadsheetError {
  const n = rows.length;
  const pairs = n - (width - OWN_COLUMNS);
  if (pairs - OWN_COLUMNS <= 0) return DIV_ZERO_ERROR;
  const columns = columnsOf(rows, width).map((column) => (method === "spearman" ? averageRanks(column) : column));
  if (!columns.every(varies)) return DIV_ZERO_ERROR;
  const design = rows.map((_, row) => [1, ...columns.slice(OWN_COLUMNS).map((column) => column[row] ?? 0)]);
  const [xResiduals, yResiduals] = [residualsOn(design, columns[0] ?? []), residualsOn(design, columns[1] ?? [])];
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
