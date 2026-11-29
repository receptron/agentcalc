/**
 * SUMIF's sum_range and AVERAGEIF's average_range need not match the criteria range: Excel takes
 * the cells from the value range's top-left cell, as many rows and columns as the criteria range
 * has (Microsoft's SUMIF and AVERAGEIF pages). Anything that is not a plain reference — a whole
 * column, a name, an expression — is left as written.
 */

import { parseRangeBounds } from "./formulaRefs";
import { indexToColumn } from "./parser";

const SINGLE_CELL = /^(.*!)?(\$?[A-Za-z]+\$?\d+)$/;

/** `ref` as a range: a single cell `B1` as `B1:B1`. */
const asRange = (ref: string): string => {
  const [, sheet = "", cell] = SINGLE_CELL.exec(ref) ?? [];
  return cell === undefined ? ref : `${sheet}${cell}:${cell}`;
};

/** `valueRef` resized from its top-left cell to `criteriaRef`'s rows and columns. */
export function alignedValueRange(valueRef: string, criteriaRef: string): string {
  const value = parseRangeBounds(asRange(valueRef.trim()));
  const criteria = parseRangeBounds(asRange(criteriaRef.trim()));
  if (value === null || criteria === null) return valueRef;
  const endCol = value.startCol + (criteria.endCol - criteria.startCol);
  const endRow = value.startRow + (criteria.endRow - criteria.startRow);
  const start = `${indexToColumn(value.startCol)}${value.startRow}`;
  return `${value.sheetPrefix}${start}:${indexToColumn(endCol)}${endRow}`;
}
