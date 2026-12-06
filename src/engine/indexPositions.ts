/**
 * Which row and column INDEX(table, row, [column]) reads, as Excel reads them. Pure.
 */

/** The size of the table INDEX picks from. */
export interface TableShape {
  rows: number;
  columns: number;
}

/** INDEX's row and column positions (1-based; `0` picks the whole line). */
export interface IndexPositions {
  rowNum: number;
  colNum: number;
}

// Excel's `0` position picks every row or column.
const WHOLE_LINE = 0;
const ONLY_LINE = 1;

/** The positions INDEX reads from its first and second index. With the column left out, a one-row
 *  table reads its index as the column (INDEX(A1:C1,2) is B1), a one-column table as the row, and a
 *  table of several rows and columns as the row with every column (INDEX(A1:C3,2) is A2:C2). */
export function indexPositions(shape: TableShape, first: number, second: number | undefined): IndexPositions {
  if (second !== undefined) return { rowNum: first, colNum: second };
  if (shape.rows === ONLY_LINE && shape.columns > ONLY_LINE) return { rowNum: ONLY_LINE, colNum: first };
  return { rowNum: first, colNum: shape.columns > ONLY_LINE ? WHOLE_LINE : ONLY_LINE };
}
