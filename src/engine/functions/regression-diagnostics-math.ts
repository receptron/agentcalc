/**
 * The Breusch-Pagan test of heteroskedasticity, as statsmodels' `het_breuschpagan(resid,
 * add_constant(x), robust)`: y is fitted on a constant and x by LINEST's least squares, and the squared
 * residuals (over their mean unless robust) are regressed on the same design. LM is n·r² of that
 * regression (Koenker's studentised form, the default) or half its explained sum of squares; F and its p
 * are that regression's own.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper, fUpper } from "./distribution-families-math";
import { fitRegression, linestTable, type RegressionData } from "./linest-math";
import { scaledRegression, unscaledTable } from "./linestScale";
import { numberOr } from "./ols-math";
import { sampleMean } from "./sampleMean";

type Read<T> = T | SpreadsheetError;

const LABELS = ["LM statistic", "LM p-value", "F-statistic", "F p-value"];

/** The auxiliary regression's table with stats, on a constant and the columns, at the data's own scale. */
function auxiliaryTable(ys: number[], columns: number[][]): { table: CellValue[][]; kept: number } {
  const scaled = scaledRegression({ ys, columns, byRows: false });
  const fit = fitRegression(scaled.data, true);
  return { table: unscaledTable(linestTable(fit, scaled.data, true), scaled), kept: fit.kept.filter(Boolean).length };
}

/** An upper tail over `degrees` degrees of freedom, or the statistic's error; none to test is #NUM!. */
const tail = (statistic: Read<number>, degrees: number, upper: (x: number) => number): Read<number> => {
  if (isSpreadsheetErrorValue(statistic)) return statistic;
  return degrees > 0 ? upper(statistic) : NUM_ERROR;
};

/** LM from the auxiliary table: n·r² (robust) or half the explained sum of squares. */
function lagrangeMultiplier(table: CellValue[][], count: number, robust: boolean): Read<number> {
  const value = numberOr(robust ? table[2]?.[0] : table[4]?.[0]);
  if (isSpreadsheetErrorValue(value)) return value;
  return robust ? count * value : value / 2;
}

/** BREUSCHPAGAN.TEST: LM, its p (χ² over the x variables kept), F and its p, as labelled rows. A
 *  perfect fit leaves no residuals to test: #NUM!. */
export function breuschPagan(data: RegressionData, robust: boolean): Read<CellValue[][]> {
  const scaled = scaledRegression(data);
  const squares = fitRegression(scaled.data, true).residuals.map((residual) => residual * residual);
  const mean = sampleMean(squares);
  if (!(mean > 0)) return NUM_ERROR;
  const { table, kept } = auxiliaryTable(robust ? squares : squares.map((square) => square / mean), scaled.data.columns);
  const lm = lagrangeMultiplier(table, squares.length, robust);
  const [f, df] = [numberOr(table[3]?.[0]), numberOr(table[3]?.[1])];
  const fP = isSpreadsheetErrorValue(df) ? df : tail(f, kept, (x) => fUpper(x, kept, df));
  const answers = [lm, tail(lm, kept, (x) => chiSquareUpper(x, kept)), f, fP];
  return LABELS.map((label, index) => [label, answers[index] ?? NUM_ERROR]);
}
