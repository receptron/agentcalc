/**
 * The rows and columns TAKE and DROP keep: of a table's cells, and of a reference, whose kept rectangle
 * is the reference they answer. Pure.
 */

import type { RangeBounds } from "../formulaRefs";

/** A part of a line of cells: from its first index up to, not including, its end. */
export type Span = [number, number];

export type SliceKind = "take" | "drop";

/** The counts of a TAKE or DROP call, each left out (undefined) or one number. */
export interface SliceCounts {
  rows: number | undefined;
  columns: number | undefined;
}

/** The kept part of a line of `size` for TAKE: the first `count`, or the last when negative. */
const takenSpan = (count: number, size: number): Span => {
  const kept = Math.min(Math.abs(Math.trunc(count)), size);
  return count < 0 ? [size - kept, size] : [0, kept];
};

/** The kept part for DROP: all but the first `count`, or all but the last when negative. */
const droppedSpan = (count: number, size: number): Span => {
  const dropped = Math.min(Math.abs(Math.trunc(count)), size);
  return count < 0 ? [0, size - dropped] : [dropped, size];
};

/** The part of a line of `size` TAKE or DROP keeps for `count`; a count left out keeps the whole line. */
export function keptSpan(kind: SliceKind, count: number | undefined, size: number): Span {
  if (kind === "take") return count === undefined ? [0, size] : takenSpan(count, size);
  return droppedSpan(count ?? 0, size);
}

/** The rectangle TAKE or DROP keeps of a reference's bounds, or null when it keeps nothing (#CALC!). */
export function slicedBounds(bounds: RangeBounds, kind: SliceKind, counts: SliceCounts): RangeBounds | null {
  const [firstRow, rowEnd] = keptSpan(kind, counts.rows, bounds.endRow - bounds.startRow + 1);
  const [firstColumn, columnEnd] = keptSpan(kind, counts.columns, bounds.endCol - bounds.startCol + 1);
  if (rowEnd <= firstRow || columnEnd <= firstColumn) return null;
  return {
    sheetPrefix: bounds.sheetPrefix,
    startRow: bounds.startRow + firstRow,
    endRow: bounds.startRow + rowEnd - 1,
    startCol: bounds.startCol + firstColumn,
    endCol: bounds.startCol + columnEnd - 1,
  };
}
