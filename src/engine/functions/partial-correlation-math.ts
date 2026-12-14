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

// A column's offset is the intercept's business: centred, a covariate far from 0 keeps its own direction
// under the solver's rank cut-off instead of reading as a multiple of the intercept. Any centre serves, the
// intercept being in the design; halving before adding keeps the midpoint and each difference finite.
const centred = (column: readonly number[]): number[] => {
  const [low, high] = column.reduce(([least, most], value) => [Math.min(least, value), Math.max(most, value)], [Infinity, -Infinity]);
  const middle = low / 2 + high / 2;
  return column.map((value) => value - middle);
};

/** ‖v‖, scaled by its largest entry so that squaring neither overflows nor underflows. */
function norm(values: readonly number[]): number {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return largest === 0 ? 0 : largest * Math.sqrt(values.reduce((sum, value) => sum + (value / largest) ** 2, 0));
}

/** `values` (centred) less their least-squares fit on the design's columns, each entry rounded once; #DIV/0!
 *  when that leaves no more of them than rounding the fit's coefficients can, numpy lstsq's rank cut-off. */
function residualsOn(design: Matrix, values: readonly number[]): number[] | SpreadsheetError {
  const coefficients = leastSquaresSolution(design, values);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const residuals = exactResidual(design, values, coefficients);
  const cutOff = Math.max(design.length, design[0]?.length ?? 0) * Number.EPSILON;
  return norm(residuals) <= cutOff * norm(values) ? DIV_ZERO_ERROR : residuals;
}

/** The partial correlation of rows [x, y, covariate…], each `width` numbers wide. Too few rows for its
 *  degrees of freedom, a column that never varies, or x or y within rounding of the covariates' span are #DIV/0!. */
export function partialCorrelation(rows: readonly (readonly number[])[], width: number, method: PartialMethod): PartialCorrelation | SpreadsheetError {
  const n = rows.length;
  const pairs = n - (width - OWN_COLUMNS);
  if (pairs - OWN_COLUMNS <= 0) return DIV_ZERO_ERROR;
  const columns = columnsOf(rows, width).map((column) => (method === "spearman" ? averageRanks(column) : column));
  if (!columns.every(varies)) return DIV_ZERO_ERROR;
  const [x = [], y = [], ...covariates] = columns.map(centred);
  const design = rows.map((_, row) => [1, ...covariates.map((column) => column[row] ?? 0)]);
  const [xResiduals, yResiduals] = [residualsOn(design, x), residualsOn(design, y)];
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
