import { isFormulaError } from "../formulaError";
import { NA_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";

/** The table `read` gives, except that a calculation failing with #N/A is one #N/A cell, as a written `NA()` is: for a
 *  function that reads #N/A as a missing value, whose calculated #N/A would otherwise be its answer. Any other
 *  failure is rethrown. */
export function naFailureAsMissing(read: () => CellValue[][]): CellValue[][] {
  try {
    return read();
  } catch (failure) {
    if (isFormulaError(failure) && failure.display === NA_ERROR.code) return [[NA_ERROR]];
    throw failure;
  }
}
