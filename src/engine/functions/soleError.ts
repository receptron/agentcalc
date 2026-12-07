/**
 * Some of Excel's table functions (SORT, SORTBY, UNIQUE, WRAPCOLS, WRAPROWS, EXPAND, ARRAYTOTEXT) answer
 * the error of an array argument that is one error value before any later argument's failure, where an
 * error among several cells is only a value to sort, wrap or pad. IRR and MIRR fail on values that are
 * one error value, after their rates.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

/** The error a table stands for when it is exactly one error value; null otherwise. */
export function soleErrorOf(table: readonly (readonly CellValue[])[]): SpreadsheetError | null {
  const only = table.length === 1 && table[0]?.length === 1 ? table[0][0] : undefined;
  return isSpreadsheetErrorValue(only) ? only : null;
}

/** The error a list of cells stands for when it is exactly one error value; null otherwise. */
export const soleErrorOfCells = (cells: readonly CellValue[]): SpreadsheetError | null => soleErrorOf([cells]);
