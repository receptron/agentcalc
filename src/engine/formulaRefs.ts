/**
 * Extract the set of cells that a formula references.
 *
 * Extracted from `src/plugins/spreadsheet/View.vue` (was the body of
 * `extractCellReferences`, cognitive complexity 32). The original
 * function combined regex scanning, range expansion, single-cell
 * parsing, and deduplication all in one body; splitting each concern
 * into a named helper brings the top-level function well under the
 * sonarjs/cognitive-complexity threshold of 15 and makes the pure
 * logic unit-testable in isolation (see
 * `test/plugins/spreadsheet/engine/test_formulaRefs.ts`).
 *
 * Tracks #175. No behavioural change — the wrapper in View.vue
 * still returns exactly the same `{ row, col }` list as before.
 */

import { columnToIndex } from "./parser.js";
import { withRangeColonSpacesClosed } from "./rangeColonSpaces";
import { isAreaOnExcelGrid } from "./excelGrid";
import { areaCells, type CellArea } from "./cellArea";
import { REF_ERROR, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import type { TableShape } from "./indexPositions";
import { lineBreaksAsSpaces } from "./lineBreaks";

/** A cell's position, 0-based. */
export interface CellCoord {
  /** The row, 0-based. */
  row: number;
  /** The column, 0-based. */
  col: number;
}

// `A1:B10`, `$A$1:$B$10`, `Sheet` refs are out of scope here — the
// caller only passes the formula body, and cross-sheet ranges never
// reached the original regex anyway. Keeping the patterns identical
// to the pre-refactor code preserves behaviour exactly.
// A reference never starts right after a digit: the `E3` of `1E3` is an exponent.
const RANGE_REGEX = /(?<![\d.])\$?[A-Z]+\$?\d+:\$?[A-Z]+\$?\d+/g;
const CELL_REGEX = /(?<![\d.])\$?[A-Z]+\$?\d+/g;

// Excel formulas start with `=`. Strip it for uniform handling.
// Keeps any inner `=` intact (Excel does not allow them but the
// caller may pass partial text during live editing).
export function stripFormulaPrefix(formula: string): string {
  return formula.startsWith("=") ? formula.slice(1) : formula;
}

const A1_REGEX = /^([A-Z]+)(\d+)$/;

// One `A1` token as its column index (0-based) and its row NUMBER as written
// (1-based). The single place a column letter + row digit pair is read, so the
// range and single-cell parsers below cannot drift apart.
function parseA1Token(token: string): { col: number; rowNumber: number } | null {
  const [, column, row] = token.match(A1_REGEX) ?? [];
  if (column === undefined || row === undefined) return null;
  return { col: columnToIndex(column), rowNumber: parseInt(row, 10) };
}

// The two endpoints of an `A1:B3` range, or null for anything that is not
// exactly two `A1` tokens joined by one colon.
function parseRangeEndpoints(body: string): { start: { col: number; rowNumber: number }; end: { col: number; rowNumber: number } } | null {
  const [startToken, endToken, ...extra] = body.split(":");
  if (startToken === undefined || endToken === undefined || extra.length > 0) return null;
  const start = parseA1Token(startToken);
  const end = parseA1Token(endToken);
  return start && end ? topLeftFirst(start, end) : null;
}

/** The rectangle between two corners, whichever was written first (`C1:A1` is `A1:C1`), as Excel reads it. */
function topLeftFirst(first: { col: number; rowNumber: number }, second: { col: number; rowNumber: number }) {
  return {
    start: { col: Math.min(first.col, second.col), rowNumber: Math.min(first.rowNumber, second.rowNumber) },
    end: { col: Math.max(first.col, second.col), rowNumber: Math.max(first.rowNumber, second.rowNumber) },
  };
}

// Expand a single range token (`A1:B3`, `$A$1:$C$5`) into every
// coordinate the range covers. Returns an empty array for malformed
// input so callers never have to handle exceptions; the worst case
// is "we silently ignored a weird-looking substring," which matches
// the original inline behaviour.
export function expandRange(rangeStr: string): CellCoord[] {
  const area = rangeArea(rangeStr);
  return area ? areaCells(area) : [];
}

/** The rectangle an `A1:B3` range covers, or null for anything else and for a corner past Excel's grid. */
function rangeArea(rangeStr: string): CellArea | null {
  const endpoints = parseRangeEndpoints(rangeStr.replace(/\$/g, ""));
  if (!endpoints) return null;
  const { start, end } = endpoints;
  if (!isAreaOnExcelGrid({ startRow: start.rowNumber, endRow: end.rowNumber, startCol: start.col, endCol: end.col })) return null;
  return { firstRow: start.rowNumber - 1, lastRow: end.rowNumber - 1, firstCol: start.col, lastCol: end.col };
}

// Expand a range OR a single cell into coordinates, upcasing first so
// lowercase references (`a1:b2`, which spreadsheets accept) are not dropped,
// and falling back to a single cell when there is no colon. `collectRangeValues`
// in the calculator used a range-only, case-sensitive regex, so `A1`,
// `$A$1:$A$10` and `a1:a10` all silently produced no values (#2356). Ordering
// matches `expandRange`: top-to-bottom, left-to-right.
export function expandRangeOrCell(ref: string): CellCoord[] | null {
  const area = rangeOrCellArea(ref);
  return area ? areaCells(area) : null;
}

/** The rectangle `expandRangeOrCell` would list, without listing it; null where it lists nothing. */
export function rangeOrCellArea(ref: string): CellArea | null {
  const upper = ref.trim().toUpperCase();
  if (upper.includes(":")) return rangeArea(upper);
  const single = parseSingleCellRef(upper);
  return single ? { firstRow: single.row, lastRow: single.row, firstCol: single.col, lastCol: single.col } : null;
}

// Parse a single cell ref (`A1`, `$A$1`, `AA100`) into a coord.
// Returns null for malformed input rather than throwing — keeps the
// caller's loop flat (the engine-layer `parseCellRef` throws, which
// is fine for the evaluator but wrong for a best-effort scanner).
/**
 * The position of an A1 address such as `B3` or `$C$10`.
 *
 * @param refStr - The address, upper case; `$` signs are ignored.
 * @returns The position, 0-based (`B3` is row 2, column 1), or null for a range, a sheet-qualified address or lower case. The row and column are not checked against the sheet's limits: `A0` answers row -1.
 */
export function parseSingleCellRef(refStr: string): CellCoord | null {
  const parsed = parseA1Token(refStr.replace(/\$/g, ""));
  return parsed ? { col: parsed.col, row: parsed.rowNumber - 1 } : null;
}

// Numeric bounds of a `A2:C10` range, with any `Sheet1!` / `'My Sheet'!`
// prefix kept verbatim so callers can rebuild sheet-qualified refs. Columns
// are 0-based (via `columnToIndex`); rows stay 1-based, matching A1 notation.
export interface RangeBounds {
  sheetPrefix: string;
  startCol: number;
  startRow: number;
  endCol: number;
  endRow: number;
}

// Split an optional sheet prefix from a range, then parse the `A2:C10` body.
// The prefix is everything up to and including the last `!`, so a quoted sheet
// name that itself contains no `!` (the common case) is preserved intact. The
// lookup functions each carried their own copy of this parse; one copy ran a
// sheet-unaware regex against the whole string and threw on `Sheet1!A2:C10`
// before the sheet-aware copy could run (#2390). Returns null for anything that
// is not a two-endpoint range so callers surface one "Invalid range" message.
// One end of a range: an optional `$` before the column and before the row, in either case.
const ANCHORED_A1 = /^\$?[A-Za-z]+\$?\d+$/;

export function parseRangeBounds(range: string): RangeBounds | null {
  const bang = range.lastIndexOf("!");
  const sheetPrefix = bang >= 0 ? range.slice(0, bang + 1) : "";
  const body = bang >= 0 ? range.slice(bang + 1) : range;
  // `$A$2:$C$9` and `a2:c9` name the same range as `A2:C9`, as they do for expandRange. A `$`
  // anywhere else (`A$$1`, `A1$`) is malformed, and stays so rather than being repaired.
  const wellAnchored = body.split(":").every((endpoint) => ANCHORED_A1.test(endpoint));
  const endpoints = wellAnchored ? parseRangeEndpoints(body.replace(/\$/g, "").toUpperCase()) : null;
  if (!endpoints) return null;
  const { start, end } = endpoints;
  return { sheetPrefix, startCol: start.col, startRow: start.rowNumber, endCol: end.col, endRow: end.rowNumber };
}

// Excel's `0` row/column index selects the entire row/column.
const WHOLE_LINE_INDEX = 0;
const FIRST_INDEX = 1;

// The 0-based offsets a 1-based INDEX position picks within a `size`-long line, truncating
// toward zero as Excel does: one offset, every offset for `0`, or null (→ #REF!) outside.
function lineOffsets(position: number, size: number): number[] | null {
  const index = Math.trunc(position);
  if (!Number.isFinite(index)) return null;
  if (index === WHOLE_LINE_INDEX) return Array.from({ length: size }, (_, offset) => offset);
  if (index < FIRST_INDEX || index > size) return null;
  return [index - FIRST_INDEX];
}

/** The first and last 0-based offsets `lineOffsets` picks, counted rather than listed (a `0` position over a whole
 *  column would list every row); `last` below `first` where it picks none. */
interface LineSpan {
  first: number;
  last: number;
}

function lineSpan(position: number, size: number): LineSpan | null {
  const index = Math.trunc(position);
  if (!Number.isFinite(index)) return null;
  if (index === WHOLE_LINE_INDEX) return { first: 0, last: size - 1 };
  if (index < FIRST_INDEX || index > size) return null;
  return { first: index - FIRST_INDEX, last: index - FIRST_INDEX };
}

/** The rectangle INDEX(range, rowNum, colNum) picks as its corners (`resolveIndexArea`'s first and last row and column),
 *  empty where an end comes before its start; null (→ #REF!) when either position falls outside. */
export function resolveIndexSpan(bounds: RangeBounds, rowNum: number, colNum: number): Omit<RangeBounds, "sheetPrefix"> | null {
  const rows = lineSpan(rowNum, bounds.endRow - bounds.startRow + 1);
  const columns = lineSpan(colNum, bounds.endCol - bounds.startCol + 1);
  if (rows === null || columns === null) return null;
  const [startRow, endRow] = [bounds.startRow + rows.first, bounds.startRow + rows.last];
  return { startRow, endRow, startCol: bounds.startCol + columns.first, endCol: bounds.startCol + columns.last };
}

/** The cells INDEX(range, rowNum, colNum) picks: absolute rows (1-based) and column indexes
 *  (0-based), several of one when a position is `0`; null (→ #REF!) when either falls outside. */
export interface IndexArea {
  rows: number[];
  colIndexes: number[];
}

/** The rows and columns `bounds` spans. */
export const tableShape = (bounds: RangeBounds): TableShape => ({ rows: bounds.endRow - bounds.startRow + 1, columns: bounds.endCol - bounds.startCol + 1 });

export function resolveIndexArea(bounds: RangeBounds, rowNum: number, colNum: number): IndexArea | null {
  const rowOffsets = lineOffsets(rowNum, bounds.endRow - bounds.startRow + 1);
  const colOffsets = lineOffsets(colNum, bounds.endCol - bounds.startCol + 1);
  if (rowOffsets === null || colOffsets === null) return null;
  return { rows: rowOffsets.map((offset) => bounds.startRow + offset), colIndexes: colOffsets.map((offset) => bounds.startCol + offset) };
}

// VLOOKUP's col_index_num / HLOOKUP's row_index_num as a 0-based offset inside
// the table, or null (→ #REF!) when it points outside. Excel rejects an index
// past the table's width; without the check the handler addressed a cell beyond
// the range and returned whatever lived there — usually a silent 0 (#2360).
export function resolveTableOffset(position: number, size: number): number | null {
  // Not `lineOffset`: INDEX reads a `0` position as "the whole line", which it
  // can collapse to one cell when the line is one long. A lookup index has no
  // such meaning — VLOOKUP's columns are numbered from 1 — so `0` is out of
  // range even for a single-column table (Codex review).
  const index = Math.trunc(position);
  if (!Number.isFinite(index)) return null;
  if (index < FIRST_INDEX || index > size) return null;
  return index - FIRST_INDEX;
}

/** The error a position outside a table is: #VALUE! before the first position the function takes
 *  (Excel's reading of a negative or zero index as a bad argument), #REF! past the table's end. */
export const positionOutsideError = (position: number, first: "lookup" | "index"): SpreadsheetError =>
  Math.trunc(position) < (first === "lookup" ? FIRST_INDEX : WHOLE_LINE_INDEX) ? VALUE_ERROR : REF_ERROR;

// Top-level: scan the formula, expand any ranges, then pick up
// remaining single-cell refs, deduplicating as we go. Kept short
// (~15 lines) so the cognitive-complexity signal lands on the
// helpers if anything grows here.
export function extractCellReferences(formula: string): CellCoord[] {
  const clean = withRangeColonSpacesClosed(lineBreaksAsSpaces(stripFormulaPrefix(formula)));
  const refs: CellCoord[] = [];
  const seen = new Set<string>();
  const addUnique = (coord: CellCoord): void => {
    const key = `${coord.row},${coord.col}`;
    if (seen.has(key)) return;
    seen.add(key);
    refs.push(coord);
  };

  for (const range of clean.match(RANGE_REGEX) ?? []) {
    for (const coord of expandRange(range)) addUnique(coord);
  }
  // Strip matched ranges so the cell-regex doesn't re-emit their
  // endpoints as standalone refs (mirrors the original's second
  // `.replace(rangeRegex, "")` pass).
  const withoutRanges = clean.replace(RANGE_REGEX, "");
  for (const cellStr of withoutRanges.match(CELL_REGEX) ?? []) {
    const coord = parseSingleCellRef(cellStr);
    if (coord) addUnique(coord);
  }
  return refs;
}
