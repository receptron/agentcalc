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
import { sharperComplement } from "./correlation-complement-math";
import { averageRanks } from "./descriptive-math";
import { fisherInterval, type CorrelationInterval } from "./fisher-interval-math";
import type { Matrix } from "./matrix-math";
import { euclidean } from "./linear-algebra-math";
import { designResidual, type DesignResidual } from "./design-residual-math";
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

/** What the design leaves of `values` (centred); #DIV/0! when that adds no direction above the design's own cut-off:
 *  within rows·ε of the larger of their norm and the design's largest singular value, as numpy's matrix_rank would
 *  judge them appended to it (rows outnumber the design's columns). */
function residualsOn({ residualOf, largestSingularValue }: DesignResidual, values: readonly number[]): number[] | SpreadsheetError {
  const residuals = residualOf(values);
  const scale = Math.max(euclidean(values), largestSingularValue);
  return euclidean(residuals) <= values.length * Number.EPSILON * scale ? DIV_ZERO_ERROR : residuals;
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
  const design: Matrix = rows.map((_, row) => [1, ...covariates.map((column) => column[row] ?? 0)]);
  const fit = designResidual(design);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const [xResiduals, yResiduals] = [residualsOn(fit, x), residualsOn(fit, y)];
  if (isSpreadsheetErrorValue(xResiduals)) return xResiduals;
  if (isSpreadsheetErrorValue(yResiduals)) return yResiduals;
  const residuals = { ys: yResiduals, xs: xResiduals };
  const r = correlation(residuals);
  if (isSpreadsheetErrorValue(r)) return r;
  const complement = sharperComplement(residuals, r);
  const interval = method === "pearson" ? fisherInterval(r, pairs, PARTIAL_CONFIDENCE, "two-sided", complement) : undefined;
  return { n, r: withoutNegativeZero(r), interval, p: correlationTail(r, pairs, complement) };
}

/** The header and the one row of values; Spearman's interval is blank. */
export function partialCorrelationTable({ n, r, interval, p }: PartialCorrelation): CellValue[][] {
  const [lower, upper]: CellValue[] = interval ?? ["", ""];
  return [[...PARTIAL_HEADER], [n, r, lower, upper, p]];
}
