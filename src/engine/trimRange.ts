/**
 * TRIMRANGE's rule: a range without its empty outer rows and columns. Pure: the bounds, whether each
 * cell holds something, and the trim modes in; the trimmed bounds out, or null (#REF!) when nothing
 * is held.
 */

import type { RangeBounds } from "./formulaRefs";

/** 0 trims nothing, 1 the leading edge, 2 the trailing edge, 3 both. */
export type TrimMode = 0 | 1 | 2 | 3;

const TRIM_MODES: readonly TrimMode[] = [0, 1, 2, 3];
const TRIMS_LEADING = new Set<TrimMode>([1, 3]);
const TRIMS_TRAILING = new Set<TrimMode>([2, 3]);

/** A trim argument read as a mode: its whole part, which must be 0 to 3; null for any other number. */
export function trimModeOf(value: number): TrimMode | null {
  const whole = Math.trunc(value);
  return TRIM_MODES.find((mode) => mode === whole) ?? null;
}

/** Whether cell (row, col) holds something; rows count from 1 and columns from 0, as in RangeBounds. */
export type IsFilled = (row: number, col: number) => boolean;

const between = (first: number, last: number): number[] => Array.from({ length: last - first + 1 }, (_, offset) => first + offset);

/** The first and last of `lines` for which `holds` is true, or null when none is. */
function heldSpan(lines: number[], holds: (line: number) => boolean): [number, number] | null {
  const first = lines.find(holds);
  const last = lines.findLast(holds);
  return first === undefined || last === undefined ? null : [first, last];
}

/** One side of the range, trimmed to the held span at the edges the mode names. */
function trimmedSide(start: number, end: number, held: [number, number], mode: TrimMode): [number, number] {
  return [TRIMS_LEADING.has(mode) ? held[0] : start, TRIMS_TRAILING.has(mode) ? held[1] : end];
}

/** `bounds` with its empty outer rows trimmed as `rowMode` says and its empty outer columns as
 *  `colMode` says; null when no cell of it holds anything. */
export function trimmedBounds(bounds: RangeBounds, isFilled: IsFilled, rowMode: TrimMode, colMode: TrimMode): RangeBounds | null {
  const columns = between(bounds.startCol, bounds.endCol);
  const rows = between(bounds.startRow, bounds.endRow);
  const heldRows = heldSpan(rows, (row) => columns.some((col) => isFilled(row, col)));
  const heldCols = heldSpan(columns, (col) => rows.some((row) => isFilled(row, col)));
  if (heldRows === null || heldCols === null) return null;
  const [startRow, endRow] = trimmedSide(bounds.startRow, bounds.endRow, heldRows, rowMode);
  const [startCol, endCol] = trimmedSide(bounds.startCol, bounds.endCol, heldCols, colMode);
  return { ...bounds, startRow, endRow, startCol, endCol };
}
