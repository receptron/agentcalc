/**
 * SUBTOTAL's rules apart from the sheet: which function a function number names, and a reference
 * cut into the ranges that leave some cells out — SUBTOTAL skips the cells that hold another
 * SUBTOTAL or AGGREGATE, so a grand total over subtotals does not count them twice, and with 101–111 the
 * cells of hidden rows (Microsoft's SUBTOTAL page).
 */

import { parseRangeBounds } from "./formulaRefs";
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

/** What tells a reference's places past the sheet: `blankAt`, and the place (a 1-based row and a column) always asked
 *  on its own, the cell being calculated, which is never left out however its row is hidden. */
export interface PastSheet {
  blankAt: BlankAt;
  apart: { row: number; col: number } | null;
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

/** The runs of kept cells along one row, as ranges. */
function rowRuns(sheetPrefix: string, row: number, spans: Span[], isSkipped: (ref: string) => boolean): string[] {
  const skipped = spans.map((span) => cellName(sheetPrefix, span.first, row)).map(isSkipped);
  const runs: Span[][] = [];
  spans.forEach((span, index) => {
    if (skipped[index] === true) return runs.push([]);
    const last = runs.at(-1);
    return last === undefined ? runs.push([span]) : last.push(span);
  });
  return runs.filter((run) => run.length > 0).map((run) => `${cellName(sheetPrefix, run[0]?.first ?? 0, row)}:${indexToColumn(run.at(-1)?.last ?? 0)}${row}`);
}

/** `ref` as ranges that leave out the cells `isSkipped` names: the reference itself when none is
 *  skipped (or it is no plain reference), else the kept runs row by row, perhaps none. `pastSheet` tells the places
 *  past the sheet, asked once per span of them; null asks every place. The checks run directly under the scans,
 *  as a skip may calculate a chain of cells, each a frame deeper. */
export function rangesWithout(ref: string, isSkipped: (cellRef: string) => boolean, pastSheet: PastSheet | null = null): string[] {
  const bounds = parseRangeBounds(asRange(ref));
  if (bounds === null) return [ref];
  const { sheetPrefix, startCol, endCol, startRow, endRow } = bounds;
  const rows = Array.from({ length: endRow - startRow + 1 }, (_, index) => startRow + index);
  const spansOf = (row: number): Span[] => rowSpans(row, startRow, startCol, endCol, pastSheet);
  const firstsOf = (row: number): string[] => spansOf(row).map((span) => cellName(sheetPrefix, span.first, row));
  const anySkipped = rows.some((row) => firstsOf(row).some(isSkipped));
  return anySkipped ? rows.flatMap((row) => rowRuns(sheetPrefix, row, spansOf(row), isSkipped)) : [ref];
}

/** The references SUBTOTAL and AGGREGATE were written, without those written empty: the function they
 *  hand them to may read an empty argument as a value (`AVERAGE(3,,6)`), which no reference is. */
export const writtenReferences = (args: string[]): string[] => args.filter((arg) => arg.trim() !== "");
