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

/** A reference's columns along one row: those checked one by one, then perhaps one span past the sheet, skipped or
 *  kept as its first place is. */
interface RowPlaces {
  each: number[];
  pastSheet: { first: number; last: number } | null;
}

/** The first column within `[low, high]` at which `blank` holds, where it holds from some column on. */
const firstBlank = (blank: (col: number) => boolean, low: number, high: number): number => {
  if (low >= high) return low;
  const middle = Math.floor((low + high) / 2);
  return blank(middle) ? firstBlank(blank, low, middle) : firstBlank(blank, middle + 1, high);
};

/** Row `row`'s places of a reference from `startCol` to `endCol`. Where no table can spill into the row up to its last
 *  place, its places past the sheet are those from the row's end on, which hold no formula, value or error, so each
 *  is skipped exactly as the first of them is: only by its row's hiding. */
function rowPlaces(row: number, startRow: number, startCol: number, endCol: number, blankAt: BlankAt | null): RowPlaces {
  const width = endCol - startCol + 1;
  const blank = (col: number): boolean => blankAt?.(row - startRow, col - startCol) === true;
  const pastFrom = width > 0 && blank(endCol) ? (blank(startCol) ? startCol : firstBlank(blank, startCol + 1, endCol)) : endCol + 1;
  const each = Array.from({ length: Math.max(0, pastFrom - startCol) }, (_, index) => startCol + index);
  return { each, pastSheet: pastFrom <= endCol ? { first: pastFrom, last: endCol } : null };
}

/** Whether `places` hold a skipped cell, asked in reading order, stopping at the first. */
const holdsSkipped = (sheetPrefix: string, row: number, { each, pastSheet }: RowPlaces, isSkipped: (ref: string) => boolean): boolean =>
  each.some((col) => isSkipped(cellName(sheetPrefix, col, row))) || (pastSheet !== null && isSkipped(cellName(sheetPrefix, pastSheet.first, row)));

/** The runs of kept cells along one row, as ranges. */
function rowRuns(sheetPrefix: string, row: number, { each, pastSheet }: RowPlaces, isSkipped: (ref: string) => boolean): string[] {
  const spans = [...each.map((col) => ({ first: col, last: col })), ...(pastSheet === null ? [] : [pastSheet])];
  const runs: { first: number; last: number }[][] = [];
  spans.forEach((span) => {
    if (isSkipped(cellName(sheetPrefix, span.first, row))) return runs.push([]);
    const last = runs.at(-1);
    return last === undefined ? runs.push([span]) : last.push(span);
  });
  return runs.filter((run) => run.length > 0).map((run) => `${cellName(sheetPrefix, run[0]?.first ?? 0, row)}:${indexToColumn(run.at(-1)?.last ?? 0)}${row}`);
}

/** `ref` as ranges that leave out the cells `isSkipped` names: the reference itself when none is
 *  skipped (or it is no plain reference), else the kept runs row by row, perhaps none. `blankAt` tells the places
 *  past the sheet, asked once per span of them; null asks every place. */
export function rangesWithout(ref: string, isSkipped: (cellRef: string) => boolean, blankAt: BlankAt | null = null): string[] {
  const bounds = parseRangeBounds(asRange(ref));
  if (bounds === null) return [ref];
  const { sheetPrefix, startCol, endCol, startRow, endRow } = bounds;
  const rows = Array.from({ length: endRow - startRow + 1 }, (_, index) => startRow + index);
  const placesOf = (row: number): RowPlaces => rowPlaces(row, startRow, startCol, endCol, blankAt);
  const anySkipped = rows.some((row) => holdsSkipped(sheetPrefix, row, placesOf(row), isSkipped));
  return anySkipped ? rows.flatMap((row) => rowRuns(sheetPrefix, row, placesOf(row), isSkipped)) : [ref];
}

/** The references SUBTOTAL and AGGREGATE were written, without those written empty: the function they
 *  hand them to may read an empty argument as a value (`AVERAGE(3,,6)`), which no reference is. */
export const writtenReferences = (args: string[]): string[] => args.filter((arg) => arg.trim() !== "");
