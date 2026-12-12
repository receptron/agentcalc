/**
 * The summary IV2SLS and PANELOLS spill, laid out as OLS's: a header row naming y and the statistic
 * (t or z), one row per coefficient with its standard error, statistic, two-sided p and 95% interval,
 * then labelled rows.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { HEADER, inference, NORMAL_HEADER, type Reference } from "./ols-math";

/** A fit's coefficients, the covariance they are tested with, and their names. */
export interface Estimate {
  names: CellValue[];
  coefficients: number[];
  covariance: number[][] | SpreadsheetError;
}

const errorOf = (covariance: number[][] | SpreadsheetError, index: number): number | SpreadsheetError =>
  isSpreadsheetErrorValue(covariance) ? covariance : Math.sqrt(covariance[index]?.[index] ?? 0);

/** The header and coefficient rows, tested by t over `reference` degrees of freedom or by z. */
export function coefficientTable(yName: CellValue, estimate: Estimate, reference: Reference): CellValue[][] {
  const header = reference === "normal" ? NORMAL_HEADER : HEADER;
  const rows = estimate.coefficients.map((coefficient, index) => {
    const error = errorOf(estimate.covariance, index);
    return [estimate.names[index] ?? "", coefficient, error, ...inference(coefficient, error, reference)];
  });
  return [[yName, ...header], ...rows];
}

/** Labelled rows under the coefficients, padded to the table's width. */
export const labelledRows = (rows: readonly (readonly [string, CellValue])[]): CellValue[][] =>
  rows.map(([label, value]) => [label, value, ...HEADER.slice(1).map(() => "")]);
