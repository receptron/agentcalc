/**
 * Telling a genuinely empty cell apart from one that holds the number 0.
 *
 * The calculator reads a blank cell as 0 for arithmetic (`=A1+1` on a blank A1
 * is 1, as in Excel). But an aggregate must not: `AVERAGE` divides by the count
 * of real values, and `COUNT` counts numbers — a blank that reads as 0 inflates
 * the denominator and the count. So range collection needs to skip the blanks,
 * which means distinguishing them from a stored 0, which this does.
 */

import { isObj } from "./guards";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";

/** Whether a stored text is no value at all. Only "" is: a text of spaces is text, as LibreOffice
 *  keeps it (ISBLANK FALSE, LEN counts the spaces, COUNTA counts the cell). */
export const isEmptyText = (text: string): boolean => text === "";

/** True when a cell holds no value at all — absent, null, or an empty string, in either the bare
 *  or the `{ v }` form. A cell containing the number 0, `false`, or any other text is NOT empty. */
export function isEmptyCell(cell: unknown): boolean {
  if (cell === null || cell === undefined) return true;
  if (typeof cell === "string") return isEmptyText(cell);
  if (isObj(cell)) {
    if (!("v" in cell)) return true;
    const value = (cell as { v: unknown }).v;
    if (value === null || value === undefined) return true;
    return typeof value === "string" && isEmptyText(value);
  }
  return false;
}

/** True when a cell holds nothing and is not a formula error. A calculated error is an object
 *  without `v`, which `isEmptyCell` alone counts as empty — and a blank reads as 0. */
export function isBlankCell(cell: unknown): boolean {
  return !isSpreadsheetErrorValue(cell) && isEmptyCell(cell);
}
