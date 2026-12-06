/**
 * How NPV, XNPV and XIRR read the cells of a cash-flow argument, as Excel reads them. Pure: cells in
 * (a blank read as ""), the cash flows or the error Excel answers out.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

const isNumber = (cell: CellValue): cell is number => typeof cell === "number";

/** NPV's reading of a reference: its numbers in order, any other cell left out, or the first error
 *  among its cells, which is the answer. */
export function referencedCashFlows(cells: readonly CellValue[]): number[] | SpreadsheetError {
  return cells.find(isSpreadsheetErrorValue) ?? cells.filter(isNumber);
}

/** XNPV's and XIRR's reading of a values or dates argument: the first error among its cells, else
 *  `refusal` when any cell is no number (XNPV answers #NUM!, XIRR #VALUE!), else the numbers. */
export function datedCashFlows(cells: readonly CellValue[], refusal: SpreadsheetError): number[] | SpreadsheetError {
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  return cells.every(isNumber) ? [...cells] : refusal;
}
