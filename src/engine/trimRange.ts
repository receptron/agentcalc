/**
 * TRIMRANGE's rule: a range without its empty outer rows and columns. Pure: the bounds, whether each
 * cell holds something, the trim modes and how far the sheet's data reaches in; the trimmed bounds out,
 * or null (#REF!) when nothing is held.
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

/** How far a sheet's cells may hold anything: rows 1 to `rows`, columns 0 to `columns` - 1; every cell past is blank. */
export interface FilledExtent {
  rows: number;
  columns: number;
}

/** The part of `bounds` inside `extent`, where its held cells can be; `bounds` itself when no extent is known. */
const insideExtent = (bounds: RangeBounds, extent: FilledExtent | undefined): RangeBounds =>
  extent ? { ...bounds, endRow: Math.min(bounds.endRow, extent.rows), endCol: Math.min(bounds.endCol, extent.columns - 1) } : bounds;

/** `bounds` with its empty outer rows trimmed as `rowMode` says and its empty outer columns as
 *  `colMode` says; null when no cell of it holds anything. Only the part inside `extent` is scanned;
 *  an edge left untrimmed stays where `bounds` has it, past the extent too. */
export function trimmedBounds(bounds: RangeBounds, isFilled: IsFilled, [rowMode, colMode]: [TrimMode, TrimMode], extent?: FilledExtent): RangeBounds | null {
  const scanned = insideExtent(bounds, extent);
  const columns = between(scanned.startCol, scanned.endCol);
  const rows = between(scanned.startRow, scanned.endRow);
  const heldRows = heldSpan(rows, (row) => columns.some((col) => isFilled(row, col)));
  const heldCols = heldSpan(columns, (col) => rows.some((row) => isFilled(row, col)));
  if (heldRows === null || heldCols === null) return null;
  const [startRow, endRow] = trimmedSide(bounds.startRow, bounds.endRow, heldRows, rowMode);
  const [startCol, endCol] = trimmedSide(bounds.startCol, bounds.endCol, heldCols, colMode);
  return { ...bounds, startRow, endRow, startCol, endCol };
}
