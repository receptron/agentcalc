/**
 * SUBTOTAL's rules apart from the sheet: which function a function number names, and a reference
 * cut into the ranges that leave some cells out — SUBTOTAL skips the cells that hold another
 * SUBTOTAL or AGGREGATE, so a grand total over subtotals does not count them twice, and with 101–111 the
 * cells of hidden rows (Microsoft's SUBTOTAL page).
 */

import { parseRangeBounds, type RangeBounds } from "./formulaRefs";
import { asRange } from "./alignedRange";
import { splitSheetReference } from "./sheetReference";
import { sameSheetName } from "./sheetNames";
import { indexToColumn } from "./parser";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

const FUNCTIONS_BY_NUMBER: Readonly<Record<number, string>> = {
  1: "AVERAGE",
  2: "COUNT",
  3: "COUNTA",
  4: "MAX",
  5: "MIN",
  6: "PRODUCT",
  7: "STDEV",
  8: "STDEVP",
  9: "SUM",
  10: "VAR",
  11: "VARP",
};
// 101–111 are the same functions leaving the sheet's hidden rows out.
const IGNORE_HIDDEN_OFFSET = 100;

/** The function SUBTOTAL's function_num names (truncated), or null for any other number. */
export function subtotalFunctionName(functionNumber: number): string | null {
  const whole = Math.trunc(functionNumber);
  return FUNCTIONS_BY_NUMBER[whole > IGNORE_HIDDEN_OFFSET ? whole - IGNORE_HIDDEN_OFFSET : whole] ?? null;
}

/** Whether function_num (truncated) leaves hidden rows out: 101–111 do, 1–11 keep the rows hidden by hand. */
export const subtotalSkipsHiddenRows = (functionNumber: number): boolean => Math.trunc(functionNumber) > IGNORE_HIDDEN_OFFSET;

/** What each function answers over no values at all: every cell skipped. */
const ANSWER_OVER_NOTHING: Readonly<Record<string, number | SpreadsheetError>> = {
  AVERAGE: DIV_ZERO_ERROR,
  STDEV: DIV_ZERO_ERROR,
  STDEVP: DIV_ZERO_ERROR,
  VAR: DIV_ZERO_ERROR,
  VARP: DIV_ZERO_ERROR,
  "STDEV.S": DIV_ZERO_ERROR,
  "STDEV.P": DIV_ZERO_ERROR,
  "VAR.S": DIV_ZERO_ERROR,
  "VAR.P": DIV_ZERO_ERROR,
  MEDIAN: NUM_ERROR,
  "MODE.SNGL": NA_ERROR,
};

export const answerOverNothing = (functionName: string): number | SpreadsheetError => ANSWER_OVER_NOTHING[functionName] ?? 0;

/** Whether `ref` (`A1`, `$A$1`, `Data!A1`) names the cell at 0-based `row` and `col` of `sheet`. A
 *  SUBTOTAL never skips its own cell: reading it is how a circular reference is caught. */
export function namesCell(ref: string, sheet: string | undefined, row: number, col: number): boolean {
  const qualified = splitSheetReference(ref);
  if (qualified !== null && (sheet === undefined || !sameSheetName(qualified.sheetName, sheet))) return false;
  const cell = (qualified?.ref ?? ref).replace(/\$/g, "").toUpperCase();
  return cell === `${indexToColumn(col)}${row + 1}`;
}

const cellName = (sheetPrefix: string, col: number, row: number): string => `${sheetPrefix}${indexToColumn(col)}${row}`;

/** Whether the place at a row and column within a reference reads as blank and reading it calculates nothing
 *  (EvaluatorContext.blankPastSheet), asked of the sheet as it stands. */
export type BlankAt = (rowWithin: number, colWithin: number) => boolean;

/** A reference's places past the sheet: `blankAt`, and `pastRow`, the row (counted within the reference) from which no
 *  row holds anything as written or as calculated, each asked of the sheet as it stands. */
export interface PlacesPastSheet {
  blankAt: BlankAt;
  pastRow: () => number;
}

/** What tells a reference's places past the sheet; the place (a 1-based row and a column) always asked on its own, the
 *  cell being calculated, which is never left out however its row is hidden; and the last row (1-based) of the run of
 *  rows hidden as the row of a cell named is. */
export interface PastSheet extends PlacesPastSheet {
  apart: { row: number; col: number } | null;
  hidingRunEnd: (cellRef: string) => number;
}

/** Columns `first` to `last` of a row, asked once, at `first`. */
interface Span {
  first: number;
  last: number;
}

/** The first column within `[low, high]` at which `blank` holds, where it holds from some column on. */
const firstBlank = (blank: (col: number) => boolean, low: number, high: number): number => {
  if (low >= high) return low;
  const middle = Math.floor((low + high) / 2);
  return blank(middle) ? firstBlank(blank, low, middle) : firstBlank(blank, middle + 1, high);
};

/** Where row `row`'s places past the sheet start: where no table can spill into the row up to `endCol`, they are those
 *  from the row's end on; else none (past `endCol`). */
function pastSheetFrom(row: number, startRow: number, startCol: number, endCol: number, pastSheet: PastSheet | null): number {
  const blank = (col: number): boolean => pastSheet?.blankAt(row - startRow, col - startCol) === true;
  if (endCol < startCol || !blank(endCol)) return endCol + 1;
  return blank(startCol) ? startCol : firstBlank(blank, startCol + 1, endCol);
}

/** Row `row`'s places of a reference from `startCol` to `endCol`, in reading order: one span per place inside the
 *  sheet, then the places past it, which hold no formula, value or error, so each is skipped exactly as the first of
 *  them is (only by its row's hiding), split around the place asked apart. */
function rowSpans(row: number, startRow: number, startCol: number, endCol: number, pastSheet: PastSheet | null): Span[] {
  const from = pastSheetFrom(row, startRow, startCol, endCol, pastSheet);
  const inside = Array.from({ length: Math.max(0, from - startCol) }, (_, index) => ({ first: startCol + index, last: startCol + index }));
  const apart = pastSheet?.apart?.row === row ? pastSheet.apart.col : null;
  if (from > endCol) return inside;
  if (apart === null || apart < from || apart > endCol) return [...inside, { first: from, last: endCol }];
  const around = [
    { first: from, last: apart - 1 },
    { first: apart, last: apart },
    { first: apart + 1, last: endCol },
  ];
  return [...inside, ...around.filter(({ first, last }) => first <= last)];
}

/** The runs of kept cells along a part's rows, as ranges: a whole part's rows all cut as its first row is. */
function partRuns(sheetPrefix: string, part: Part, spans: Span[], isSkipped: (ref: string) => boolean): string[] {
  const skipped = spans.map((span) => cellName(sheetPrefix, span.first, part.first)).map(isSkipped);
  const runs: Span[][] = [];
  spans.forEach((span, index) => {
    if (skipped[index] === true) return runs.push([]);
    const last = runs.at(-1);
    return last === undefined ? runs.push([span]) : last.push(span);
  });
  const named = (run: Span[]): string => `${cellName(sheetPrefix, run[0]?.first ?? 0, part.first)}:${indexToColumn(run.at(-1)?.last ?? 0)}${part.last}`;
  return runs.filter((run) => run.length > 0).map(named);
}

/** Rows `first` to `last` of a reference: one row asked span by span, or, `whole`, rows past the sheet hidden alike, asked
 *  once. */
interface Part {
  first: number;
  last: number;
  whole: boolean;
}

/** Whether `row` and every row of the reference below it hold nothing and no table can spill into them, asked when the
 *  scan reaches the row: a check of a row above may have calculated a table that spilled. */
function pastFrom(row: number, { startRow, startCol, endCol }: RangeBounds, pastSheet: PastSheet): boolean {
  const within = row - startRow;
  return within >= pastSheet.pastRow() && pastSheet.blankAt(within, 0) && pastSheet.blankAt(within, endCol - startCol);
}

/** Rows `row` to the reference's end, past the sheet, cut where their hiding changes, the row of the cell being
 *  calculated on its own: a check of a place there answers by its row's hiding alone, as the first of a run does. */
function restParts(row: number, bounds: RangeBounds, pastSheet: PastSheet): Part[] {
  const { sheetPrefix, startCol, endCol, endRow } = bounds;
  const apart = pastSheet.apart !== null && pastSheet.apart.col >= startCol && pastSheet.apart.col <= endCol ? pastSheet.apart.row : null;
  const parts: Part[] = [];
  // A loop, not recursion: a sheet may hide every other row.
  for (let first = row; first <= endRow; first = (parts.at(-1)?.last ?? endRow) + 1) {
    // At least the row itself, so the scan moves on whatever the sheet's spans hold.
    const runEnd = Math.max(first, Math.min(endRow, pastSheet.hidingRunEnd(cellName(sheetPrefix, startCol, first))));
    if (first === apart) parts.push({ first, last: first, whole: false });
    else parts.push({ first, last: apart !== null && apart > first && apart <= runEnd ? apart - 1 : runEnd, whole: true });
  }
  return parts;
}

/** Visits the reference's parts in reading order until `visit` answers true, and whether it did: each row on its own
 *  until the scan reaches the rows past the sheet. */
function someParts(bounds: RangeBounds, pastSheet: PastSheet | null, visit: (part: Part) => boolean): boolean {
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    if (pastSheet !== null && pastFrom(row, bounds, pastSheet)) return restParts(row, bounds, pastSheet).some(visit);
    if (visit({ first: row, last: row, whole: false })) return true;
  }
  return false;
}

/** `ref` as ranges that leave out the cells `isSkipped` names: the reference itself when none is
 *  skipped (or it is no plain reference), else the kept runs row by row, perhaps none. `pastSheet` tells the places
 *  past the sheet, asked once per span of them, and the rows wholly past it once per run of rows hidden alike; null
 *  asks every place. The checks run directly under the scans, as a skip may calculate a chain of cells, each a frame
 *  deeper. */
export function rangesWithout(ref: string, isSkipped: (cellRef: string) => boolean, pastSheet: PastSheet | null = null): string[] {
  const bounds = parseRangeBounds(asRange(ref));
  if (bounds === null) return [ref];
  const { sheetPrefix, startCol, endCol, startRow } = bounds;
  const spansOf = (part: Part): Span[] => (part.whole ? [{ first: startCol, last: endCol }] : rowSpans(part.first, startRow, startCol, endCol, pastSheet));
  if (!someParts(bounds, pastSheet, (part) => spansOf(part).some((span) => isSkipped(cellName(sheetPrefix, span.first, part.first))))) return [ref];
  const kept: string[] = [];
  someParts(bounds, pastSheet, (part) => kept.push(...partRuns(sheetPrefix, part, spansOf(part), isSkipped)) < 0);
  return kept;
}

/** The references SUBTOTAL and AGGREGATE were written, without those written empty: the function they
 *  hand them to may read an empty argument as a value (`AVERAGE(3,,6)`), which no reference is. */
export const writtenReferences = (args: string[]): string[] => args.filter((arg) => arg.trim() !== "");
