/**
 * Ramsey's RESET and the Goldfeld-Quandt test, as statsmodels' linear_reset (test_type "fitted", the
 * non-robust covariance) and het_goldfeldquandt, each on y against a constant and x fitted by LINEST's
 * least squares. RESET's Wald statistic is the sum of squares the powers of the fitted values add, over
 * the augmented fit's σ², taken from the orthogonal basis so no difference of two large sums is formed.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper, fCdf, fUpper } from "./distribution-families-math";
import { fitRegression, orthogonalise, type RegressionData } from "./linest-math";
import { scaledRegression } from "./linestScale";
import { dot, projectedOut } from "./projection";

type Read<T> = T | SpreadsheetError;

export type GoldfeldQuandtAlternative = "increasing" | "decreasing" | "two-sided";
export const GOLDFELD_QUANDT_ALTERNATIVES: readonly GoldfeldQuandtAlternative[] = ["increasing", "decreasing", "two-sided"];

export interface ResetOptions {
  power: number;
  useF: boolean;
}

interface PartFit {
  ssr: number;
  df: number;
  perfect: boolean;
}

export interface GoldfeldQuandtOptions {
  /** A column of x (counted from 0) to sort the rows by, or null to keep their order. */
  sortColumn: number | null;
  split: number | null;
  drop: number | null;
  alternative: GoldfeldQuandtAlternative;
}

const MIN_POWER = 2;
const TWO_SIDES = 2;

/** y on a constant and `columns`: the residual sum of squares, the residual degrees of freedom (n less
 *  the rank), and the sum of squares the last `last` columns add after the rest. A column of those left
 *  out as collinear adds nothing, as statsmodels' pseudo-inverse Wald test counts it. */
function residualFit(ys: readonly number[], columns: readonly number[][], last = 0): { ssr: number; df: number; added: number } {
  const { basis, squaredLengths, kept } = orthogonalise([ys.map(() => 1), ...columns], true);
  const { shares, residual } = projectedOut(basis, squaredLengths, [...ys]);
  const keptLast = kept.slice(kept.length - last).filter(Boolean).length;
  const tail = Array.from({ length: keptLast }, (_, step) => basis.length - keptLast + step);
  const added = tail.reduce((sum, j) => sum + (shares[j] ?? 0) ** 2 * (squaredLengths[j] ?? 0), 0);
  return { ssr: dot(residual, residual), df: ys.length - basis.length, added };
}

/** RESET.TEST: the Wald test that the fitted values' powers 2 … `power` add nothing: χ² (or, with
 *  use_f, F) and its p, the restrictions, and with F the residual degrees of freedom. */
export function resetTest(data: RegressionData, { power, useF }: ResetOptions): Read<CellValue[][]> {
  if (!(Number.isInteger(power) && power >= MIN_POWER)) return NUM_ERROR;
  const scaled = scaledRegression(data).data;
  const fitted = fitRegression(scaled, true).residuals.map((residual, row) => (scaled.ys[row] ?? 0) - residual);
  const powers = Array.from({ length: power - 1 }, (_, step) => fitted.map((value) => value ** (step + MIN_POWER)));
  const { ssr, df, added } = residualFit(scaled.ys, [...scaled.columns, ...powers], powers.length);
  if (!(df > 0) || !(ssr > 0)) return NUM_ERROR;
  const wald = added / (ssr / df);
  const q = powers.length;
  if (!useF)
    return [
      ["statistic", wald],
      ["pvalue", chiSquareUpper(wald, q)],
      ["df", q],
    ];
  return [
    ["statistic", wald / q],
    ["pvalue", fUpper(wald / q, q, df)],
    ["df", q],
    ["df_denom", df],
  ];
}

/** statsmodels' reading of split and drop: a share of n below 1, else a count of rows (NaN when it is
 *  not a whole number, which statsmodels refuses as a slice index). */
const rowsOf = (value: number, n: number): number => (value > 0 && value < 1 ? Math.trunc(n * value) : Number.isInteger(value) ? value : Number.NaN);

// Residuals below this share of a part's spread are rounding, not data: F would be noise over noise.
const PERFECT_FIT_SHARE = Number.EPSILON;

/** One part's fit, and whether it is perfect: no spread in y, or residuals within rounding of 0. */
function partFit(ys: readonly number[], columns: readonly number[][]): PartFit {
  const fit = residualFit(ys, columns);
  const mean = ys.reduce((sum, value) => sum + value, 0) / ys.length;
  const spread = ys.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  return { ...fit, perfect: !(spread > 0 && fit.ssr / spread >= PERFECT_FIT_SHARE) };
}

/** The row order: sorted (stably) by the sort column, or as given. */
const rowOrder = ({ ys, columns }: RegressionData, sortColumn: number | null): number[] => {
  const order = ys.map((_, row) => row);
  const key = sortColumn === null ? null : columns[sortColumn];
  return key ? order.toSorted((a, b) => (key[a] ?? 0) - (key[b] ?? 0)) : order;
};

/** The F p value under the alternative, as statsmodels orders its degrees of freedom. */
function goldfeldQuandtP(f: number, first: number, second: number, alternative: GoldfeldQuandtAlternative): number {
  if (alternative === "increasing") return fUpper(f, first, second);
  if (alternative === "decreasing") return fUpper(1 / f, second, first);
  return TWO_SIDES * Math.min(fCdf(f, second, first), fUpper(f, second, first));
}

/** GOLDFELDQUANDT.TEST: the ratio of the residual variances of the rows after the split (and the rows
 *  dropped) to those before it, and its p. A part left without residual degrees of freedom, or a perfect fit before the split: #NUM!. */
export function goldfeldQuandt(data: RegressionData, options: GoldfeldQuandtOptions): Read<CellValue[][]> {
  const scaled = scaledRegression(data).data;
  const n = scaled.ys.length;
  const order = rowOrder(scaled, options.sortColumn);
  const split = options.split === null ? Math.floor(n / 2) : rowsOf(options.split, n);
  const start = split + (options.drop === null ? 0 : rowsOf(options.drop, n));
  if (!(split >= 0 && start >= split)) return NUM_ERROR;
  const part = (rows: number[]) =>
    partFit(
      rows.map((row) => scaled.ys[row] ?? 0),
      scaled.columns.map((column) => rows.map((row) => column[row] ?? 0)),
    );
  const [first, second] = [part(order.slice(0, split)), part(order.slice(start))];
  if (!(first.df > 0 && second.df > 0) || first.perfect) return NUM_ERROR;
  const f = second.ssr / second.df / (first.ssr / first.df);
  return [
    ["statistic", f],
    ["pvalue", goldfeldQuandtP(f, first.df, second.df, options.alternative)],
  ];
}
