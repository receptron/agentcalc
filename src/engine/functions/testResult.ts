/**
 * A hypothesis test's result as scipy's result objects carry it: the statistic, the p value, and the
 * degrees of freedom where the test has them. A test answers its p value, or, asked for the detail,
 * spills the result as label / value rows.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";

export interface TestResult {
  statistic: number;
  pvalue: number;
  df?: number;
}

export type TestOutcome = TestResult | SpreadsheetError;

/** A statistic scipy answers NaN for is #DIV/0!, an infinite one #NUM!. */
export const statisticCell = (statistic: number): CellValue => {
  if (Number.isNaN(statistic)) return DIV_ZERO_ERROR;
  return Number.isFinite(statistic) ? statistic : NUM_ERROR;
};

/** statistic, pvalue and, when the test has them, df, each beside its label. */
export function testRows({ statistic, pvalue, df }: TestResult): CellValue[][] {
  const rows: CellValue[][] = [
    ["statistic", statisticCell(statistic)],
    ["pvalue", pvalue],
  ];
  return df === undefined ? rows : [...rows, ["df", df]];
}

/** The p value alone, or the whole result's rows when `detail` asks for them. */
export function testAnswer(outcome: TestOutcome, detail: boolean): FormulaValue {
  if (isSpreadsheetErrorValue(outcome)) return outcome;
  return detail ? testRows(outcome) : outcome.pvalue;
}
