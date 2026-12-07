/**
 * The limits GROUPBY and PIVOTBY set on their arguments before laying out a table: how deep the totals
 * may go, which error answers when the function argument fails, and a filter that keeps no row.
 */

import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";

/** A total depth as given when it is whole and no deeper than the axis has key columns (one at least),
 *  else #VALUE!: Excel refuses 2.5 rather than truncating it, and a level past the last key column. */
export const totalDepthWithin = (depth: number, keyWidth: number): number | SpreadsheetError =>
  Number.isInteger(depth) && Math.abs(depth) <= Math.max(keyWidth, 1) ? depth : VALUE_ERROR;

/** The answer when the function argument fails: a values argument that is a single error comes first
 *  (`GROUPBY(1,H1,H2)` is H1's error), else the function's failure. */
export function failedFunctionAnswer(functionFailure: SpreadsheetError, values: CellArray): SpreadsheetError {
  const sole = values.length === 1 && values[0]?.length === 1 ? values[0][0] : undefined;
  return isSpreadsheetErrorValue(sole) ? sole : functionFailure;
}

/** A filter_array's kept rows, or #VALUE! when it keeps none. */
export const rowsKept = (kept: boolean[]): boolean[] | SpreadsheetError => (kept.includes(true) ? kept : VALUE_ERROR);
