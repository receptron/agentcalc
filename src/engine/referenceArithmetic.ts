/**
 * The references OFFSET and INDIRECT name, worked out from text and numbers, as Microsoft's pages
 * describe them. Pure: a reference's text and numbers in, the bounds or text of a reference out
 * (null where Excel answers #REF!).
 */

import { parseRangeBounds, type RangeBounds } from "./formulaRefs";
import { indexToColumn } from "./parser";
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "./cellArray";

const SINGLE_CELL_BODY = /^\$?[A-Z]{1,3}\$?\d+$/i;
const R1C1_ENDPOINT = /^R(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?$/i;

/** Where a reference's sheet prefix ends (just past its `!`), or 0 when it names none. */
function sheetPrefixEnd(text: string): number {
  const bang = text.lastIndexOf("!");
  return bang === -1 ? 0 : bang + 1;
}

/** The bounds of a reference to one cell or a range, perhaps on a named sheet; null for anything else. */
export function referenceBounds(reference: string): RangeBounds | null {
  const text = reference.trim();
  const body = text.slice(sheetPrefixEnd(text));
  return parseRangeBounds(SINGLE_CELL_BODY.test(body) ? `${text}:${body}` : text);
}

const onSheet = (bounds: RangeBounds): boolean =>
  bounds.startRow >= 1 && bounds.startCol >= 0 && bounds.endRow <= MAX_TABLE_ROWS && bounds.endCol < MAX_TABLE_COLUMNS;

/** A reference written for bounds: one cell as `C3`, a range as `C3:D4`, after the sheet prefix. */
export function referenceText(bounds: RangeBounds): string {
  const start = `${indexToColumn(bounds.startCol)}${bounds.startRow}`;
  const end = `${indexToColumn(bounds.endCol)}${bounds.endRow}`;
  return `${bounds.sheetPrefix}${start === end ? start : `${start}:${end}`}`;
}

/** One side of an OFFSET: where it starts and how far it reaches; a negative size reaches back. */
function span(start: number, shift: number, size: number): [number, number] {
  const first = start + Math.trunc(shift);
  const length = Math.trunc(size);
  return length < 0 ? [first + length + 1, first] : [first, first + length - 1];
}

export interface OffsetShape {
  rows: number;
  cols: number;
  /** Left out: the base reference's own height or width. */
  height?: number | undefined;
  width?: number | undefined;
}

/** OFFSET: `base` moved `rows` down and `cols` right, `height` × `width` in size; null (#REF!) for a
 *  size of 0 or a reference that leaves the sheet. */
export function offsetBounds(base: RangeBounds, shape: OffsetShape): RangeBounds | null {
  const height = shape.height ?? base.endRow - base.startRow + 1;
  const width = shape.width ?? base.endCol - base.startCol + 1;
  if (Math.trunc(height) === 0 || Math.trunc(width) === 0) return null;
  const [startRow, endRow] = span(base.startRow, shape.rows, height);
  const [startCol, endCol] = span(base.startCol, shape.cols, width);
  const moved = { sheetPrefix: base.sheetPrefix, startRow, endRow, startCol, endCol };
  return onSheet(moved) ? moved : null;
}

/** The 1-based row or 0-based column one R1C1 part names: absolute `R2`, relative `R[-1]`, or the
 *  current one when the number is left out. */
function r1c1Part(part: string | undefined, current: number | undefined, base: number): number | null {
  if (part === undefined) return current === undefined ? null : current + base;
  if (!part.startsWith("[")) return Number(part) - 1 + base;
  return current === undefined ? null : current + Number(part.slice(1, -1)) + base;
}

/** One R1C1 endpoint (`R2C3`, `R[1]C[-1]`) as a 1-based row and 0-based column, relative to `current`. */
function r1c1Endpoint(text: string, current: { row: number; col: number } | undefined): { row: number; col: number } | null {
  const [, rowPart, colPart] = R1C1_ENDPOINT.exec(text) ?? [];
  if (!R1C1_ENDPOINT.test(text)) return null;
  const row = r1c1Part(rowPart, current?.row, 1);
  const col = r1c1Part(colPart, current?.col, 0);
  return row === null || col === null ? null : { row, col };
}

function r1c1Bounds(prefix: string, body: string, current: { row: number; col: number } | undefined): RangeBounds | null {
  const [first = "", second = first, ...extra] = body.split(":");
  const [start, end] = [r1c1Endpoint(first, current), r1c1Endpoint(second, current)];
  if (!start || !end || extra.length > 0) return null;
  return {
    sheetPrefix: prefix,
    startRow: Math.min(start.row, end.row),
    endRow: Math.max(start.row, end.row),
    startCol: Math.min(start.col, end.col),
    endCol: Math.max(start.col, end.col),
  };
}

/** INDIRECT: the reference `text` names, in A1 style or (`isA1` false) R1C1 style, relative parts
 *  counted from `current` (0-based); null (#REF!) for text that is no reference on the sheet. */
export function indirectBounds(text: string, isA1: boolean, current?: { row: number; col: number }): RangeBounds | null {
  // Text with spaces around the reference names none (`" B2 "`), as in Excel.
  const trimmed = text.trim();
  if (trimmed !== text) return null;
  const prefixEnd = sheetPrefixEnd(trimmed);
  const bounds = isA1 ? referenceBounds(trimmed) : r1c1Bounds(trimmed.slice(0, prefixEnd), trimmed.slice(prefixEnd), current);
  return bounds && onSheet(bounds) ? bounds : null;
}
