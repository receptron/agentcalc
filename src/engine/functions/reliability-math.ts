/**
 * Scale reliability as pingouin computes it over a complete subjects × items (or targets × raters) table:
 * cronbach_alpha with its F-based confidence interval, and intraclass_corr's six coefficients with their F
 * tests and 95% intervals, from the two-way ANOVA mean squares. Pure.
 */

import { DIV_ZERO_ERROR, NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { fUpper, fUpperQuantile } from "./distribution-families-math";
import type { Matrix } from "./matrix-math";

const MIN_SIDE = 2;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]): number => sum(values) / values.length;
const columnOf = (rows: Matrix, column: number): number[] => rows.map((row) => row[column] ?? 0);
const columnsOf = (rows: Matrix): number[][] => Array.from({ length: rows[0]?.length ?? 0 }, (_, column) => columnOf(rows, column));

/** The sample variance (n − 1). */
function variance(values: readonly number[]): number {
  const centre = mean(values);
  return sum(values.map((value) => (value - centre) ** 2)) / (values.length - 1);
}

/** #N/A for fewer than two rows or two columns. */
export const tooSmall = (rows: Matrix): SpreadsheetError | undefined => (rows.length < MIN_SIDE || (rows[0]?.length ?? 0) < MIN_SIDE ? NA_ERROR : undefined);

export interface CronbachFit {
  alpha: number;
  lower: number;
  upper: number;
  n: number;
  k: number;
}

/** cronbach_alpha: k/(k − 1)·(1 − Σ item variances / variance of the total), and the interval
 *  1 − (1 − α)·F⁻¹ on n − 1 and (n − 1)(k − 1) degrees of freedom; #DIV/0! when the total never varies. */
export function cronbachAlpha(rows: Matrix, confidence: number): CronbachFit | SpreadsheetError {
  const [n, k] = [rows.length, rows[0]?.length ?? 0];
  const itemVariance = sum(columnsOf(rows).map(variance));
  const totalVariance = variance(rows.map(sum));
  if (totalVariance === 0) return DIV_ZERO_ERROR;
  const alpha = (k / (k - 1)) * (1 - itemVariance / totalVariance);
  const tail = (1 - confidence) / 2;
  const [df1, df2] = [n - 1, (n - 1) * (k - 1)];
  const lower = 1 - (1 - alpha) * fUpperQuantile(tail, df1, df2);
  const upper = 1 - (1 - alpha) * fUpperQuantile(1 - tail, df1, df2);
  return { alpha, lower, upper, n, k };
}

export interface MeanSquares {
  n: number;
  k: number;
  /** Between targets (rows). */
  msb: number;
  /** Between raters (columns). */
  msj: number;
  /** Residual. */
  mse: number;
  /** Within targets: raters and residual together. */
  msw: number;
}

/** The two-way ANOVA mean squares of a table with one rating per target and rater; the residual summed
 *  from each cell's own deviation rather than by difference, so it keeps its digits when it is small. */
export function meanSquares(rows: Matrix): MeanSquares {
  const [n, k] = [rows.length, rows[0]?.length ?? 0];
  const grand = mean(rows.flat());
  const rowMeans = rows.map(mean);
  const columnMeans = columnsOf(rows).map(mean);
  const ssb = k * sum(rowMeans.map((value) => (value - grand) ** 2));
  const ssj = n * sum(columnMeans.map((value) => (value - grand) ** 2));
  const sse = sum(rows.flatMap((row, r) => row.map((value, c) => (value - (rowMeans[r] ?? 0) - (columnMeans[c] ?? 0) + grand) ** 2)));
  return { n, k, msb: ssb / (n - 1), msj: ssj / (k - 1), mse: sse / ((n - 1) * (k - 1)), msw: (ssj + sse) / (n * (k - 1)) };
}

export const ICC_TYPES = ["icc1", "icc2", "icc3", "icc1k", "icc2k", "icc3k"] as const;
export type IccType = (typeof ICC_TYPES)[number];

/** pingouin's name of each type, in its table's order. */
export const ICC_NAMES: Readonly<Record<IccType, string>> = {
  icc1: "ICC(1,1)",
  icc2: "ICC(A,1)",
  icc3: "ICC(C,1)",
  icc1k: "ICC(1,k)",
  icc2k: "ICC(A,k)",
  icc3k: "ICC(C,k)",
};

export interface IccRow {
  icc: number;
  f: number;
  df1: number;
  df2: number;
  pvalue: number;
  lower: number;
  upper: number;
}

/** The six coefficients, as pingouin writes them. */
export function iccCoefficients({ n, k, msb, msj, mse, msw }: MeanSquares): Record<IccType, number> {
  return {
    icc1: (msb - msw) / (msb + (k - 1) * msw),
    icc2: (msb - mse) / (msb + (k - 1) * mse + (k * (msj - mse)) / n),
    icc3: (msb - mse) / (msb + (k - 1) * mse),
    icc1k: (msb - msw) / msb,
    icc2k: (msb - mse) / (msb + (msj - mse) / n),
    icc3k: (msb - mse) / msb,
  };
}

// pingouin's intervals are always 95%.
const ICC_TAIL = 0.025;

/** The bounds of the one-way and consistency intervals from F and its degrees of freedom: for a single
 *  rater, (F′ − 1)/(F′ + k − 1); for the mean of k raters, 1 − 1/F′. */
function fBounds(f: number, df1: number, df2: number, k: number, average: boolean): [number, number] {
  const low = f / fUpperQuantile(ICC_TAIL, df1, df2);
  const high = f * fUpperQuantile(ICC_TAIL, df2, df1);
  const bound = (value: number): number => (average ? 1 - 1 / value : (value - 1) / (value + k - 1));
  return [bound(low), bound(high)];
}

/** ICC(A,1)'s interval by Satterthwaite's degrees of freedom v, as pingouin computes it. */
function agreementBounds({ n, k, msb, msj, mse }: MeanSquares, icc: number): [number, number] {
  const fj = msj / mse;
  const spread = n * (1 + (k - 1) * icc) - k * icc;
  const v = ((n - 1) * (k - 1) * (k * icc * fj + spread) ** 2) / ((n - 1) * k ** 2 * icc ** 2 * fj ** 2 + spread ** 2);
  const fu = fUpperQuantile(ICC_TAIL, n - 1, v);
  const fl = fUpperQuantile(ICC_TAIL, v, n - 1);
  const scale = k * msj + (k * n - k - n) * mse;
  return [(n * (msb - fu * mse)) / (fu * scale + n * msb), (n * (fl * msb - mse)) / (scale + n * fl * msb)];
}

/** The k-rater interval from the single-rater one, by Spearman-Brown. */
const spearmanBrown = ([low, high]: [number, number], k: number): [number, number] => [(low * k) / (1 + low * (k - 1)), (high * k) / (1 + high * (k - 1))];

interface FTest {
  f: number;
  df1: number;
  df2: number;
}

/** One row of the table: the coefficient, its F test and p, and its interval. */
const iccRow = (value: number, test: FTest, [lower, upper]: [number, number]): IccRow => ({
  icc: value,
  ...test,
  pvalue: fUpper(test.f, test.df1, test.df2),
  lower,
  upper,
});

const boundsOf = (test: FTest, k: number, average: boolean): [number, number] => fBounds(test.f, test.df1, test.df2, k, average);

/** pingouin's whole table: each type's coefficient, F, degrees of freedom, p and 95% interval. */
export function iccTable(squares: MeanSquares): Record<IccType, IccRow> {
  const { n, k, msb, mse, msw } = squares;
  const icc = iccCoefficients(squares);
  const oneWay: FTest = { f: msb / msw, df1: n - 1, df2: n * (k - 1) };
  const twoWay: FTest = { f: msb / mse, df1: n - 1, df2: (n - 1) * (k - 1) };
  const agreement = agreementBounds(squares, icc.icc2);
  return {
    icc1: iccRow(icc.icc1, oneWay, boundsOf(oneWay, k, false)),
    icc2: iccRow(icc.icc2, twoWay, agreement),
    icc3: iccRow(icc.icc3, twoWay, boundsOf(twoWay, k, false)),
    icc1k: iccRow(icc.icc1k, oneWay, boundsOf(oneWay, k, true)),
    icc2k: iccRow(icc.icc2k, twoWay, spearmanBrown(agreement, k)),
    icc3k: iccRow(icc.icc3k, twoWay, boundsOf(twoWay, k, true)),
  };
}
