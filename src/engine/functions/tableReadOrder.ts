/**
 * Which is read first, a data table or the one-value arguments beside it. Excel evaluates a table written
 * as a value (`1/0`, `"x"`, `{1;2}`) with the call's arguments, so its failure comes first; a reference it
 * scans only when the function reads it, after the one-value arguments (`TRIMMEAN(B1,A1)` with B1 `#DIV/0!`
 * and A1 `"x"` is `#VALUE!`).
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { isSoleReference } from "../spillCandidate";

type Read<T> = T | SpreadsheetError;

/** Whether the table argument written as `text` is read before the one-value arguments. */
export const readsTableFirst = (text: string): boolean => !isSoleReference(text);

/** The table and the one-value arguments, read in that order when `tableFirst`, else the other way; the
 *  first failure is the answer. */
export function inReadOrder<T, S>(tableFirst: boolean, readTable: () => Read<T>, readScalars: () => Read<S>): Read<[T, S]> {
  if (tableFirst) {
    const table = readTable();
    if (isSpreadsheetErrorValue(table)) return table;
    const scalars = readScalars();
    return isSpreadsheetErrorValue(scalars) ? scalars : [table, scalars];
  }
  const scalars = readScalars();
  if (isSpreadsheetErrorValue(scalars)) return scalars;
  const table = readTable();
  return isSpreadsheetErrorValue(table) ? table : [table, scalars];
}
