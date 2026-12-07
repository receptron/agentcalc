/**
 * SUMIF's sum_range and AVERAGEIF's average_range need not match the criteria range: Excel takes
 * the cells from the value range's top-left cell, as many rows and columns as the criteria range
 * has (Microsoft's SUMIF and AVERAGEIF pages). A whole column or row starts at its first cell. A
 * name or an expression is left as written, and so is any value range when the criteria range is
 * no plain range.
 */

import { parseRangeBounds } from "./formulaRefs";
import { indexToColumn } from "./parser";

const SINGLE_CELL = /^(.*!)?(\$?[A-Za-z]+\$?\d+)$/;
const WHOLE_COLUMNS = /^(.*!)?\$?([A-Za-z]+):\$?[A-Za-z]+$/;
const WHOLE_ROWS = /^(.*!)?\$?(\d+):\$?\d+$/;

/** `ref` as a range: a single cell `B1` as `B1:B1`. */
export const asRange = (ref: string): string => {
  const [, sheet = "", cell] = SINGLE_CELL.exec(ref) ?? [];
  return cell === undefined ? ref : `${sheet}${cell}:${cell}`;
};

/** The first cell of a whole column (`B:B` is B1) or row (`2:2` is A2), as a range; else `ref`. */
const firstCellOfWhole = (ref: string): string => {
  const [, columnSheet = "", column] = WHOLE_COLUMNS.exec(ref) ?? [];
  if (column !== undefined) return asRange(`${columnSheet}${column}1`);
  const [, rowSheet = "", row] = WHOLE_ROWS.exec(ref) ?? [];
  return row === undefined ? ref : asRange(`${rowSheet}A${row}`);
};

/** `valueRef` resized from its top-left cell to `criteriaRef`'s rows and columns. */
export function alignedValueRange(valueRef: string, criteriaRef: string): string {
  const value = parseRangeBounds(firstCellOfWhole(asRange(valueRef.trim())));
  const criteria = parseRangeBounds(asRange(criteriaRef.trim()));
  if (value === null || criteria === null) return valueRef;
  const endCol = value.startCol + (criteria.endCol - criteria.startCol);
  const endRow = value.startRow + (criteria.endRow - criteria.startRow);
  const start = `${indexToColumn(value.startCol)}${value.startRow}`;
  return `${value.sheetPrefix}${start}:${indexToColumn(endCol)}${endRow}`;
}
