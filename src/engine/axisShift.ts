/**
 * Where a reference's rows (or columns) go when rows (or columns) of its sheet are inserted or
 * deleted, as Excel moves them. Indexes are 1-based along one axis. Pure.
 */

export interface AxisChange {
  kind: "insert" | "delete";
  /** The first row or column inserted or deleted. */
  at: number;
  count: number;
  /** The last row or column on the grid along this axis. */
  last: number;
}

/** The rows or columns a reference covers, `start` to `end` as written (a reversed range keeps its order). */
export interface IndexSpan {
  start: number;
  end: number;
}

/** Inserting moves every index at or past `at`; a first end pushed off the grid is gone, a last end is held at its edge. */
function insertedSpan(low: number, high: number, change: AxisChange): IndexSpan | null {
  const moved = (index: number): number => (index >= change.at ? index + change.count : index);
  const start = moved(low);
  return start > change.last ? null : { start, end: Math.min(moved(high), change.last) };
}

/** Deleting drops the block's indexes: an end inside it moves to the block's edge; a span wholly inside it is gone. */
function deletedSpan(low: number, high: number, change: AxisChange): IndexSpan | null {
  const blockEnd = change.at + change.count - 1;
  if (low >= change.at && high <= blockEnd) return null;
  const pastBlock = (index: number, inside: number): number => {
    if (index < change.at) return index;
    return index > blockEnd ? index - change.count : inside;
  };
  return { start: pastBlock(low, change.at), end: pastBlock(high, change.at - 1) };
}

/** Where `span` goes after `change`; null when the cells it covered are gone (Excel's `#REF!`). */
export function shiftedSpan(span: IndexSpan, change: AxisChange): IndexSpan | null {
  const reversed = span.start > span.end;
  const [low, high] = reversed ? [span.end, span.start] : [span.start, span.end];
  const shifted = change.kind === "insert" ? insertedSpan(low, high, change) : deletedSpan(low, high, change);
  if (shifted === null || !reversed) return shifted;
  return { start: shifted.end, end: shifted.start };
}
