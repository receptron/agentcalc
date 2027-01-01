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
import type { ReadArea } from "./spillProbe";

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

/** Whether the place at a row and column within a reference reads as blank and reading it calculates nothing, though
 *  it may note a read by a table being calculated, asked of the sheet as it stands. */
export type BlankAt = (rowWithin: number, colWithin: number) => boolean;

/** A reference's places past the sheet: `blankAt`; `pastRow`, the row (counted within the reference) from which no
 *  row holds anything as written or as calculated, each asked of the sheet as it stands; and `readInPlaceOf`, which
 *  reads the first place of each area (rows and columns within the reference) where `blankAt` holds as reading all of
 *  it, until the answer is called. */
export interface PlacesPastSheet {
  blankAt: BlankAt;
  pastRow: () => number;
  readInPlaceOf: (areas: readonly ReadArea[]) => () => void;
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

/** Columns `first` to `last`, one span each. */
const singles = (first: number, last: number): Span[] =>
  Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => ({ first: first + index, last: first + index }));

/** Row `row`'s places from `from` to `endCol`, past the sheet, which hold no formula, value or error, so each is skipped
 *  exactly as the first of them is (only by its row's hiding), split around the place asked apart. */
function pastSpans(row: number, from: number, endCol: number, pastSheet: PastSheet | null): Span[] {
  const apart = pastSheet?.apart?.row === row ? pastSheet.apart.col : null;
  if (from > endCol) return [];
  if (apart === null || apart < from || apart > endCol) return [{ first: from, last: endCol }];
  const around = [
    { first: from, last: apart - 1 },
    { first: apart, last: apart },
    { first: apart + 1, last: endCol },
  ];
  return around.filter(({ first, last }) => first <= last);
}

/** Where a part's places past the sheet start, asked before its places inside the sheet are checked: a whole part has
 *  none inside. */
const pastStart = (part: Part, { startRow, startCol, endCol }: RangeBounds, pastSheet: PastSheet | null): number =>
  part.whole ? startCol : pastSheetFrom(part.first, startRow, startCol, endCol, pastSheet);

/** A part's spans from `from`, asked once its places inside the sheet were checked: past the sheet as `pastSpans` cuts
 *  them where they still start at `from`, else one place each, as a check inside may have spilled a table into them. */
function tailSpans(part: Part, from: number, bounds: RangeBounds, pastSheet: PastSheet | null): Span[] {
  const { startRow, startCol, endCol } = bounds;
  if (part.whole) return [{ first: startCol, last: endCol }];
  if (pastSheetFrom(part.first, startRow, startCol, endCol, pastSheet) !== from) return singles(from, endCol);
  return pastSpans(part.first, from, endCol, pastSheet);
}

/** The runs of kept cells along a part's rows, as ranges, `skipped` telling each span: a whole part's rows all cut as
 *  its first row is. */
function partRuns(sheetPrefix: string, part: Part, spans: Span[], skipped: boolean[]): string[] {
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

/** Whether the row `offset` rows into the reference and every row below it hold nothing and no table can spill into
 *  them, asked when the scan reaches the row: a check of a row above may have calculated a table that spilled. */
function pastFrom(offset: number, { endCol, startCol }: RangeBounds, pastSheet: PastSheet): boolean {
  return offset >= pastSheet.pastRow() && pastSheet.blankAt(offset, 0) && pastSheet.blankAt(offset, endCol - startCol);
}

/** The last offset of the part starting at `offset`, its run of rows hidden alike ending at `runEnd`: the row of the cell
 *  being calculated, `apart`, on its own. */
const partEnd = (offset: number, runEnd: number, apart: number | null): number => {
  if (apart === null || offset === apart) return apart === null ? runEnd : offset;
  return apart > offset && apart <= runEnd ? apart - 1 : runEnd;
};

/** Visits rows `from` rows into the reference to its end, past the sheet, cut where their hiding changes, until `visit`
 *  answers true, and whether it did: a check of a place there answers by its row's hiding alone, as the first of a run
 *  does. Each part is cut as it is visited, so a sheet hiding every other row holds no list of them. */
function someRestParts(from: number, bounds: RangeBounds, pastSheet: PastSheet, visit: (part: Part) => boolean): boolean {
  const { sheetPrefix, startRow, startCol, endCol, endRow } = bounds;
  const apart = pastSheet.apart !== null && pastSheet.apart.col >= startCol && pastSheet.apart.col <= endCol ? pastSheet.apart.row - startRow : null;
  // A loop, not recursion, as a sheet may hide every other row; at least the row itself, whatever the spans hold.
  for (let offset = from; offset <= endRow - startRow;) {
    const runEnd = Math.max(offset, Math.min(endRow, pastSheet.hidingRunEnd(cellName(sheetPrefix, startCol, startRow + offset))) - startRow);
    const last = partEnd(offset, runEnd, apart);
    if (visit({ first: startRow + offset, last: startRow + last, whole: offset !== apart })) return true;
    offset = last + 1;
  }
  return false;
}

/** Visits the reference's parts in reading order until `visit` answers true, and whether it did: each row on its own
 *  until the scan reaches the rows past the sheet. Offsets, not rows: past the integers a double holds, a row plus one
 *  is the row itself. */
function someParts(bounds: RangeBounds, pastSheet: PastSheet | null, visit: (part: Part) => boolean): boolean {
  for (let offset = 0; offset <= bounds.endRow - bounds.startRow; offset += 1) {
    if (pastSheet !== null && pastFrom(offset, bounds, pastSheet)) return someRestParts(offset, bounds, pastSheet, visit);
    const row = bounds.startRow + offset;
    if (visit({ first: row, last: row, whole: false })) return true;
  }
  return false;
}

/** Reads each of `spans` of a part, asked at its first place only, as asking all its places, until the answer is
 *  called. */
function askedInPlace(part: Part, spans: Span[], { startRow, startCol }: RangeBounds, pastSheet: PastSheet | null): () => void {
  const [top, bottom] = [part.first - startRow, part.last - startRow];
  const wide = spans.filter((span) => span.last > span.first || bottom > top);
  if (pastSheet === null || wide.length === 0) return () => undefined;
  return pastSheet.readInPlaceOf(wide.map((span) => ({ top, bottom, left: span.first - startCol, right: span.last - startCol })));
}

const firstPlaces = (bounds: RangeBounds, part: Part, spans: Span[]): string[] => spans.map((span) => cellName(bounds.sheetPrefix, span.first, part.first));

/** Whether `isSkipped` names the first place of some span of a part, those inside the sheet checked first. */
const skipsSome =
  (bounds: RangeBounds, pastSheet: PastSheet | null, isSkipped: (cellRef: string) => boolean) =>
  (part: Part): boolean => {
    const from = pastStart(part, bounds, pastSheet);
    if (firstPlaces(bounds, part, singles(bounds.startCol, from - 1)).some(isSkipped)) return true;
    const tail = tailSpans(part, from, bounds, pastSheet);
    const restore = askedInPlace(part, tail, bounds, pastSheet);
    try {
      return firstPlaces(bounds, part, tail).some(isSkipped);
    } finally {
      restore();
    }
  };

/** A part's kept runs, its places inside the sheet checked first. */
function partKept(part: Part, bounds: RangeBounds, pastSheet: PastSheet | null, isSkipped: (cellRef: string) => boolean): string[] {
  const from = pastStart(part, bounds, pastSheet);
  const inside = singles(bounds.startCol, from - 1);
  const insideSkipped = firstPlaces(bounds, part, inside).map(isSkipped);
  const tail = tailSpans(part, from, bounds, pastSheet);
  const restore = askedInPlace(part, tail, bounds, pastSheet);
  try {
    const tailSkipped = firstPlaces(bounds, part, tail).map(isSkipped);
    return partRuns(bounds.sheetPrefix, part, [...inside, ...tail], [...insideSkipped, ...tailSkipped]);
  } finally {
    restore();
  }
}

/** `ref` as ranges that leave out the cells `isSkipped` names: the reference itself when none is
 *  skipped (or it is no plain reference), else the kept runs row by row, perhaps none. `pastSheet` tells the places
 *  past the sheet, asked once per span of them, and the rows wholly past it once per run of rows hidden alike, a span's
 *  first place read as all of them; null asks every place. The checks run directly under the scans, as a skip may
 *  calculate a chain of cells, each a frame deeper. */
export function rangesWithout(ref: string, isSkipped: (cellRef: string) => boolean, pastSheet: PastSheet | null = null): string[] {
  const bounds = parseRangeBounds(asRange(ref));
  if (bounds === null) return [ref];
  if (!someParts(bounds, pastSheet, skipsSome(bounds, pastSheet, isSkipped))) return [ref];
  const kept: string[] = [];
  someParts(bounds, pastSheet, (part) => {
    // One run at a time: spreading a row's thousands of runs into push needs stack the checks have used.
    partKept(part, bounds, pastSheet, isSkipped).forEach((run) => kept.push(run));
    return false;
  });
  return kept;
}

/** The references SUBTOTAL and AGGREGATE were written, without those written empty: the function they
 *  hand them to may read an empty argument as a value (`AVERAGE(3,,6)`), which no reference is. */
export const writtenReferences = (args: string[]): string[] => args.filter((arg) => arg.trim() !== "");
