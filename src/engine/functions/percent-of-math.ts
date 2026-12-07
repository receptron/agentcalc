/**
 * PERCENTOF's rules: the sum of a subset over the sum of all, each summed as SUM sums; an error read
 * from a range or an array is #NUM!, as Excel records (`PERCENTOF(2,{1,#DIV/0!,3})`), where one written
 * as the argument passes (`PERCENTOF(#N/A,10)` is #N/A).
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isRefusal } from "./referencedError";

const total = (numbers: readonly number[]): number => numbers.reduce((sum, value) => sum + value, 0);

/** The share `subset` is of `all`; #DIV/0! when all adds up to 0. */
export function percentOf(subset: readonly number[], all: readonly number[]): number | SpreadsheetError {
  const whole = total(all);
  return whole === 0 ? DIV_ZERO_ERROR : total(subset) / whole;
}

/** An error PERCENTOF collects, by whether it was written as the argument. */
export const percentOfError = (error: SpreadsheetError, isScalar: boolean): SpreadsheetError => (isScalar || isRefusal(error) ? error : NUM_ERROR);
