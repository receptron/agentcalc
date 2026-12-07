import { fitsInSheet } from "./cellArray";
import { parseRangeBounds } from "./formulaRefs";
import { indexToColumn } from "./parser";

const span = (first: number, last: number): number[] => Array.from({ length: last - first + 1 }, (_, offset) => first + offset);

/** The cells of one area written corner to corner (`Data!$A$1:B2`), as addresses in rows, the sheet prefix kept;
 *  null for a single cell, a whole column or row, or an area larger than a sheet can hold. Pure. */
export function areaCellGrid(reference: string): string[][] | null {
  const bounds = parseRangeBounds(reference.trim());
  if (bounds === null) return null;
  const { sheetPrefix, startCol, startRow, endCol, endRow } = bounds;
  if (!fitsInSheet(endRow - startRow + 1, endCol - startCol + 1)) return null;
  return span(startRow, endRow).map((row) => span(startCol, endCol).map((col) => `${sheetPrefix}${indexToColumn(col)}${row}`));
}
