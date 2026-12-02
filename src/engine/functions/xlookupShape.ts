import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

/** An array's size: rows down and columns across. One value is one row of one column. */
export interface ArrayShape {
  rows: number;
  cols: number;
}

const spansRows = (shape: ArrayShape): boolean => shape.rows > 1;
const spansCols = (shape: ArrayShape): boolean => shape.cols > 1;

/** XLOOKUP's error for its arrays' shapes, or undefined when they fit. The lookup array is one row or one
 *  column; the return array has as many rows as a column, or as many columns as a row. A single-cell
 *  lookup array is both, so any return array fits it. */
export function xlookupShapeError(lookup: ArrayShape, result: ArrayShape): SpreadsheetError | undefined {
  if (spansRows(lookup) && spansCols(lookup)) return VALUE_ERROR;
  if (spansRows(lookup)) return result.rows === lookup.rows ? undefined : VALUE_ERROR;
  if (spansCols(lookup)) return result.cols === lookup.cols ? undefined : VALUE_ERROR;
  return undefined;
}
