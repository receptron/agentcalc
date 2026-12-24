/**
 * OLS's rules: statsmodels' regression summary (`sm.OLS(y, X).fit()`) built from the table LINEST
 * answers with stats, so its coefficients and standard errors are LINEST's: each coefficient's t,
 * two-sided p and 95% interval from Student's t, r², adjusted r², F and its p, the Durbin-Watson
 * statistic of the residuals, the number of observations and the residual degrees of freedom.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fUpper } from "./distribution-families-math";
import { doubledStudentTail, normalUpperQuantile, normalUpperTail } from "./distribution-math";
import { endsAround, studentReach, upperCritical } from "./student-reach-math";
import { dot } from "./projection";
import type { ReferenceSize } from "./oversizedBlock";

type Read<T> = T | SpreadsheetError;

export const HEADER = ["coef", "std err", "t", "P>|t|", "[0.025", "0.975]"];
export const NORMAL_HEADER = ["coef", "std err", "z", "P>|z|", "[0.025", "0.975]"];
// The interval statsmodels' conf_int() gives by default: 95%, so 2.5% in each tail.
const TAIL_SHARE = 0.025;

/** The fit OLS summarises: LINEST's table with stats, the residuals in data order, which x
 *  variables were kept (a collinear one is left out), and the names of y and each x. */
export interface OlsFit {
  table: CellValue[][];
  residuals: number[];
  kept: boolean[];
  withConstant: boolean;
  yName: CellValue;
  names: CellValue[];
  /** Tested by z and the normal, as statsmodels' robust fits with use_t=False: the Wald F's p then has
   *  `fDenominator` degrees of freedom (the residual ones when left out). */
  normal?: { fDenominator?: number };
}

/** Student's t with the residual degrees of freedom, or the standard normal. */
export type Reference = Read<number> | "normal";

// A coefficient row's cells after the name, coefficient and standard error: t, p and the interval.
const TESTED_CELLS = HEADER.length - 2;

/** A LINEST cell as a number, its error, or #NUM! for anything else. */
export function numberOr(cell: CellValue | undefined): Read<number> {
  if (typeof cell === "number") return cell;
  return isSpreadsheetErrorValue(cell) ? cell : NUM_ERROR;
}

const repeated = (cell: CellValue, count: number): CellValue[] => Array.from({ length: count }, () => cell);

/** The reference's interval half-width for a standard error (its upper quantile times the error, from logs where a t
 *  quantile is past the largest double) and twice its upper tail, the t's doubled before a subnormal last rounding. */
const referenceOf = (reference: number | "normal"): { reach: (error: number) => number; twoTails: (statistic: number) => number } =>
  reference === "normal"
    ? { reach: (error) => normalUpperQuantile(TAIL_SHARE) * error, twoTails: (statistic) => 2 * normalUpperTail(statistic) }
    : { reach: (error) => studentReach(upperCritical(TAIL_SHARE, reference), error), twoTails: (statistic) => doubledStudentTail(statistic, reference) };

/** t (or z), its two-sided p and the interval for one coefficient with standard error `error`; a
 *  standard error of 0 (a perfect fit) leaves t and p without a value: #NUM!, as LINEST's F. */
export function inference(coefficient: number, error: Read<number>, reference: Reference): CellValue[] {
  if (isSpreadsheetErrorValue(error)) return repeated(error, TESTED_CELLS);
  if (isSpreadsheetErrorValue(reference)) return repeated(reference, TESTED_CELLS);
  const { reach, twoTails } = referenceOf(reference);
  const interval = endsAround(coefficient, reach(error), (end) => end);
  if (error === 0) return [NUM_ERROR, NUM_ERROR, ...interval];
  const t = coefficient / error;
  return [t, twoTails(Math.abs(t)), ...interval];
}

/** One row of the coefficient table: name, coefficient, standard error, t, p and the interval. A
 *  variable left out as collinear keeps LINEST's 0 and 0, with nothing to test: #N/A. */
function coefficientRow(name: CellValue, coefficient: CellValue | undefined, error: CellValue | undefined, df: Reference, kept: boolean): CellValue[] {
  const value = numberOr(coefficient);
  if (!kept) return [name, value, numberOr(error), ...repeated(NA_ERROR, TESTED_CELLS)];
  if (isSpreadsheetErrorValue(value)) return [name, ...repeated(value, TESTED_CELLS + 2)];
  return [name, value, numberOr(error), ...inference(value, numberOr(error), df)];
}

/** The coefficient rows: the constant first when there is one, then each x in order (LINEST lists
 *  them from the last x to the first, then the constant). */
function coefficientRows(fit: OlsFit, df: Reference): CellValue[][] {
  const [coefficients = [], errors = []] = fit.table;
  const last = fit.names.length;
  const constant = fit.withConstant ? [coefficientRow("const", coefficients[last], errors[last], df, true)] : [];
  const variables = fit.names.map((name, index) =>
    coefficientRow(name, coefficients[last - 1 - index], errors[last - 1 - index], df, fit.kept[index] ?? false),
  );
  return [...constant, ...variables];
}

/** Durbin-Watson: the sum of squared differences of successive residuals over their sum of squares;
 *  a perfect fit divides by 0: #NUM!, as LINEST's statistics. */
export function durbinWatson(residuals: readonly number[]): Read<number> {
  const steps = residuals.slice(1).map((residual, index) => residual - (residuals[index] ?? 0));
  const squares = dot([...residuals], [...residuals]);
  return squares === 0 ? NUM_ERROR : dot(steps, steps) / squares;
}

/** Adjusted r²: 1 − (1 − r²)(n − c)/df, c 1 with a constant and 0 without, as statsmodels. */
function adjustedRSquared(rSquared: Read<number>, n: number, df: Read<number>, withConstant: boolean): Read<number> {
  if (isSpreadsheetErrorValue(rSquared)) return rSquared;
  if (isSpreadsheetErrorValue(df)) return df;
  return df === 0 ? NUM_ERROR : 1 - ((1 - rSquared) * (n - (withConstant ? 1 : 0))) / df;
}

/** F's upper tail with the kept variables' and the residuals' degrees of freedom. */
function fProbability(f: Read<number>, kept: number, df: Read<number>): Read<number> {
  if (isSpreadsheetErrorValue(f)) return f;
  return isSpreadsheetErrorValue(df) ? df : fUpper(f, kept, df);
}

/** The label and value rows under the coefficient table. */
function summaryRows(fit: OlsFit, df: Read<number>): CellValue[][] {
  const [, , [rSquared] = [], [f] = []] = fit.table;
  const n = fit.residuals.length;
  const r2 = numberOr(rSquared);
  const fValue = numberOr(f);
  const blank = HEADER.slice(1).map(() => "");
  return [
    ["R-squared", r2],
    ["Adj. R-squared", adjustedRSquared(r2, n, df, fit.withConstant)],
    ["F-statistic", fValue],
    ["Prob (F-statistic)", fProbability(fValue, fit.kept.filter(Boolean).length, fit.normal?.fDenominator ?? df)],
    ["Durbin-Watson", durbinWatson(fit.residuals)],
    ["No. Observations", n],
    ["Df Residuals", df],
  ].map((row) => row.concat(blank));
}

/** OLS: the coefficient table under a header row, then the summary rows. */
export function olsSummary(fit: OlsFit): CellValue[][] {
  const df = numberOr(fit.table[3]?.[1]);
  const header = fit.normal ? NORMAL_HEADER : HEADER;
  return [[fit.yName, ...header], ...coefficientRows(fit, fit.normal ? "normal" : df), ...summaryRows(fit, df)];
}

/** known_y and known_x without their header, and the names it gives: the first row of each when
 *  known_y is a column, the first column of each when known_y is a row. */
export interface Unheaded {
  yGrid: CellValue[][];
  xGrid: CellValue[][] | null;
  yName: CellValue;
  names: CellValue[] | null;
}

const afterFirstColumn = (grid: CellValue[][]): CellValue[][] => grid.map((row) => row.slice(1));

const isRowOfY = (yGrid: CellValue[][]): boolean => yGrid.length === 1 && (yGrid[0]?.length ?? 0) > 1;

/** known_x's size once `withoutHeader` takes its header off: its first column beside a row of y, else its first row. */
export const withoutHeaderSize = (yGrid: CellValue[][], { rows, columns }: ReferenceSize): ReferenceSize =>
  isRowOfY(yGrid) ? { rows, columns: Math.max(columns - 1, 0) } : { rows: Math.max(rows - 1, 0), columns };

export function withoutHeader(yGrid: CellValue[][], xGrid: CellValue[][] | null): Unheaded {
  if (isRowOfY(yGrid)) {
    return {
      yGrid: afterFirstColumn(yGrid),
      xGrid: xGrid && afterFirstColumn(xGrid),
      yName: yGrid[0]?.[0] ?? "",
      names: xGrid && xGrid.map((row) => row[0] ?? ""),
    };
  }
  return { yGrid: yGrid.slice(1), xGrid: xGrid && xGrid.slice(1), yName: yGrid[0]?.[0] ?? "", names: xGrid && (xGrid[0] ?? []) };
}

/** x1, x2, … for variables without a header, as statsmodels names them. */
export const defaultNames = (count: number): CellValue[] => Array.from({ length: count }, (_, index) => `x${index + 1}`);
