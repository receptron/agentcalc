/**
 * PERCENTOF's rule: the sum of a subset over the sum of all, each summed as SUM sums.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

const total = (numbers: readonly number[]): number => numbers.reduce((sum, value) => sum + value, 0);

/** The share `subset` is of `all`; #DIV/0! when all adds up to 0. */
export function percentOf(subset: readonly number[], all: readonly number[]): number | SpreadsheetError {
  const whole = total(all);
  return whole === 0 ? DIV_ZERO_ERROR : total(subset) / whole;
}
