/**
 * The reference XLOOKUP answers, as Excel answers one: the cell of a return range of one row or one
 * column at the matched position, or, from a return range of several rows and columns, the matched row
 * (a lookup down a column) or column (along a row). So an aggregate reads it as that reference: a blank
 * cell found is no value (`COUNTA(XLOOKUP(2,D1:D3,E1:E3))` is 0 when E2 is blank). Pure.
 */
import type { RangeBounds } from "./formulaRefs";

/** Which way the lookup array runs: along a row, or down a column (one cell counts as a column). */
export type LookupDirection = "column" | "row";

/** The direction a lookup array of `bounds` runs. */
export const lookupDirection = ({ startRow, endRow, startCol, endCol }: RangeBounds): LookupDirection =>
  startRow === endRow && startCol !== endCol ? "row" : "column";

const spansSeveral = ({ startRow, endRow, startCol, endCol }: RangeBounds): boolean => startRow !== endRow && startCol !== endCol;

/** The cell `matchIdx` places into a return range of one row or one column, or null past its end. */
function cellAt(bounds: RangeBounds, matchIdx: number): RangeBounds | null {
  const alongRow = bounds.startRow === bounds.endRow;
  const [first, last] = alongRow ? [bounds.startCol, bounds.endCol] : [bounds.startRow, bounds.endRow];
  const at = first + matchIdx;
  if (matchIdx < 0 || at > last) return null;
  return alongRow ? { ...bounds, startCol: at, endCol: at } : { ...bounds, startRow: at, endRow: at };
}

/** The row (a lookup down a column) or column (along a row) `matchIdx` picks from a return range of
 *  several rows and columns, or null past its end. */
function lineAt(bounds: RangeBounds, direction: LookupDirection, matchIdx: number): RangeBounds | null {
  if (matchIdx < 0) return null;
  if (direction === "row") {
    const col = bounds.startCol + matchIdx;
    return col > bounds.endCol ? null : { ...bounds, startCol: col, endCol: col };
  }
  const row = bounds.startRow + matchIdx;
  return row > bounds.endRow ? null : { ...bounds, startRow: row, endRow: row };
}

/** The part of the return range `returnBounds` XLOOKUP answers at `matchIdx` (0-based) of a lookup array
 *  running `direction`, or null where it answers no part of it (#N/A past the end). */
export function lookedUpBounds(returnBounds: RangeBounds, direction: LookupDirection, matchIdx: number): RangeBounds | null {
  return spansSeveral(returnBounds) ? lineAt(returnBounds, direction, matchIdx) : cellAt(returnBounds, matchIdx);
}
