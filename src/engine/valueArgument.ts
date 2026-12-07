/**
 * ROW, COLUMN, ROWS and COLUMNS given a value that names no reference (`COLUMN(IF({1,1}=1,{1,2}/{0,1}))`, `ROWS(42)`).
 * A value has no row or column, so ROW and COLUMN answer #VALUE! for each element, except that an error element
 * stays the error it is; a table answers element by element in its own shape. ROWS and COLUMNS count a value as
 * the one cell it fills, and an error value is the answer.
 */

import { isCellArray } from "./cellArray";
import type { RangeBounds } from "./formulaRefs";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";

const positionOfElement = (element: CellValue): CellValue => (isSpreadsheetErrorValue(element) ? element : VALUE_ERROR);

/** ROW's or COLUMN's answer for a value: each element's own error, or #VALUE! for any other element. */
export const valuePositions = (value: FormulaValue): FormulaValue =>
  isCellArray(value) ? value.map((row) => row.map(positionOfElement)) : positionOfElement(value);

/** The area a value fills, from the top-left: one cell for a scalar, its rows and columns for a table;
 *  the error a scalar error is. */
export function valueArea(value: FormulaValue): RangeBounds | SpreadsheetError {
  if (isSpreadsheetErrorValue(value)) return value;
  const rows = isCellArray(value) ? value.length : 1;
  const columns = isCellArray(value) ? (value[0]?.length ?? 0) : 1;
  return { sheetPrefix: "", startRow: 0, endRow: rows - 1, startCol: 0, endCol: columns - 1 };
}
