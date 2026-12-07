/**
 * The references OFFSET and INDIRECT name, worked out from text and numbers, as Microsoft's pages
 * describe them. Pure: a reference's text and numbers in, the bounds or text of a reference out
 * (null where Excel answers #REF!).
 */

import { parseRangeBounds, type RangeBounds } from "./formulaRefs";
import { columnToIndex, indexToColumn } from "./parser";
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "./cellArray";
import { isWrittenSheetPrefix } from "./sheetReference";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "./excelGrid";
import { wrappedR1C1Index } from "./r1c1Offset";

const SINGLE_CELL_BODY = /^\$?[A-Z]{1,3}\$?\d+$/i;
const R1C1_ENDPOINT = /^R(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?$/i;
const A1_WHOLE_COLUMNS = /^\$?([A-Z]{1,3}):\$?([A-Z]{1,3})$/i;
const A1_WHOLE_ROWS = /^\$?(\d+):\$?(\d+)$/;
const R1C1_WHOLE_ENDPOINT = /^([RC])(\[-?\d+\]|\d+)?$/i;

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

/** An OFFSET height or width as a whole number of cells: truncated toward zero, except that a size that is
 *  not 0 but truncates to 0 counts as one cell, its sign kept (Excel records a width of 0.9 as one column). */
export function offsetSize(size: number): number {
  const whole = Math.trunc(size);
  if (whole !== 0) return whole;
  return size === 0 ? 0 : Math.sign(size);
}

/** OFFSET: `base` moved `rows` down and `cols` right, `height` × `width` in size; null (#REF!) for a
 *  size of 0 or a reference that leaves the sheet. */
export function offsetBounds(base: RangeBounds, shape: OffsetShape): RangeBounds | null {
  const height = offsetSize(shape.height ?? base.endRow - base.startRow + 1);
  const width = offsetSize(shape.width ?? base.endCol - base.startCol + 1);
  if (height === 0 || width === 0) return null;
  const [startRow, endRow] = span(base.startRow, shape.rows, height);
  const [startCol, endCol] = span(base.startCol, shape.cols, width);
  const moved = { sheetPrefix: base.sheetPrefix, startRow, endRow, startCol, endCol };
  return onSheet(moved) ? moved : null;
}

interface R1C1Axis {
  /** What the axis's first index is written as: rows count from 1, columns from 0. */
  base: number;
  length: number;
}

const ROW_AXIS: R1C1Axis = { base: 1, length: EXCEL_ROWS };
const COLUMN_AXIS: R1C1Axis = { base: 0, length: EXCEL_COLUMNS };

/** The 1-based row or 0-based column one R1C1 part names: absolute `R2`, relative `R[-1]` (wrapped
 *  round the grid's edge), or the current one when the number is left out. */
function r1c1Part(part: string | undefined, current: number | undefined, axis: R1C1Axis): number | null {
  if (part === undefined) return current === undefined ? null : current + axis.base;
  if (!part.startsWith("[")) return Number(part) - 1 + axis.base;
  if (current === undefined) return null;
  const index = wrappedR1C1Index(current, Number(part.slice(1, -1)), axis.length);
  return index === null ? null : index + axis.base;
}

/** One R1C1 endpoint (`R2C3`, `R[1]C[-1]`) as a 1-based row and 0-based column, relative to `current`. */
function r1c1Endpoint(text: string, current: { row: number; col: number } | undefined): { row: number; col: number } | null {
  const [, rowPart, colPart] = R1C1_ENDPOINT.exec(text) ?? [];
  if (!R1C1_ENDPOINT.test(text)) return null;
  const row = r1c1Part(rowPart, current?.row, ROW_AXIS);
  const col = r1c1Part(colPart, current?.col, COLUMN_AXIS);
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
  if (!isWrittenSheetPrefix(trimmed.slice(0, prefixEnd))) return null;
  const bounds = isA1 ? referenceBounds(trimmed) : r1c1Bounds(trimmed.slice(0, prefixEnd), trimmed.slice(prefixEnd), current);
  return bounds && onSheet(bounds) ? bounds : null;
}

/** The whole columns or rows two ends name, as A1 text (`A:B`, `2:3`); null past the sheet's edge. */
function wholeText(kind: "R" | "C", ends: number[]): string | null {
  const [first = 0, last = first] = ends;
  const limit = kind === "R" ? MAX_TABLE_ROWS : MAX_TABLE_COLUMNS - 1;
  const lowest = kind === "R" ? 1 : 0;
  if ([first, last].some((end) => end < lowest || end > limit)) return null;
  return kind === "R" ? `${first}:${last}` : `${indexToColumn(first)}:${indexToColumn(last)}`;
}

/** A1 whole columns (`A:B`) or rows (`2:3`) as A1 text, an undefined for any other text. */
function a1Whole(body: string): string | null | undefined {
  const [, firstColumn, lastColumn] = A1_WHOLE_COLUMNS.exec(body) ?? [];
  if (firstColumn && lastColumn) return wholeText("C", [columnToIndex(firstColumn.toUpperCase()), columnToIndex(lastColumn.toUpperCase())]);
  const [, firstRow, lastRow] = A1_WHOLE_ROWS.exec(body) ?? [];
  return firstRow && lastRow ? wholeText("R", [Number(firstRow), Number(lastRow)]) : undefined;
}

/** R1C1 whole rows (`R2`, `R[1]:R3`) or columns (`C1`, `C[-1]`) as A1 text, an undefined for any other text. */
function r1c1Whole(body: string, current: { row: number; col: number } | undefined): string | null | undefined {
  const ends = body.split(":").map((end) => R1C1_WHOLE_ENDPOINT.exec(end));
  const kinds = new Set(ends.map((end) => end?.[1]?.toUpperCase()));
  const [kind] = kinds;
  if (ends.length > 2 || kinds.size !== 1 || (kind !== "R" && kind !== "C")) return undefined;
  const numbers = ends.map((end) => (kind === "R" ? r1c1Part(end?.[2], current?.row, ROW_AXIS) : r1c1Part(end?.[2], current?.col, COLUMN_AXIS)));
  return numbers.every((end): end is number => end !== null) ? wholeText(kind, numbers) : null;
}

/** INDIRECT: the whole columns or rows `text` names, as A1 text after its sheet prefix (`Data!A:A`),
 *  for bounding as a written whole reference is; null (#REF!) for ones off the sheet, undefined for
 *  text that names no whole columns or rows. */
export function indirectWholeText(text: string, isA1: boolean, current?: { row: number; col: number }): string | null | undefined {
  if (text.trim() !== text) return undefined;
  const prefixEnd = sheetPrefixEnd(text);
  if (!isWrittenSheetPrefix(text.slice(0, prefixEnd))) return undefined;
  const body = text.slice(prefixEnd);
  const whole = isA1 ? a1Whole(body) : r1c1Whole(body, current);
  return typeof whole === "string" ? `${text.slice(0, prefixEnd)}${whole}` : whole;
}
