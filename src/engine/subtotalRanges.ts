/**
 * SUBTOTAL's rules apart from the sheet: which function a function number names, and a reference
 * cut into the ranges that leave some cells out — SUBTOTAL skips the cells that hold another
 * SUBTOTAL, so a grand total over subtotals does not count them twice (Microsoft's SUBTOTAL page).
 */

import { parseRangeBounds } from "./formulaRefs";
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
// 101–111 are the same functions leaving hidden rows out; no row is ever hidden here.
const IGNORE_HIDDEN_OFFSET = 100;

/** The function SUBTOTAL's function_num names (truncated), or null for any other number. */
export function subtotalFunctionName(functionNumber: number): string | null {
  const whole = Math.trunc(functionNumber);
  return FUNCTIONS_BY_NUMBER[whole > IGNORE_HIDDEN_OFFSET ? whole - IGNORE_HIDDEN_OFFSET : whole] ?? null;
}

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

const SUBTOTAL_FORMULA = /^=\s*SUBTOTAL\s*\(/i;

/** Whether a cell's formula (null for none) is a SUBTOTAL that SUBTOTAL leaves out. */
export const isSubtotalFormula = (formula: string | null): boolean => formula !== null && SUBTOTAL_FORMULA.test(formula);

/** Whether `ref` (`A1`, `$A$1`, `Data!A1`) names the cell at 0-based `row` and `col` of `sheet`. A
 *  SUBTOTAL never skips its own cell: reading it is how a circular reference is caught. */
export function namesCell(ref: string, sheet: string | undefined, row: number, col: number): boolean {
  const qualified = splitSheetReference(ref);
  if (qualified !== null && (sheet === undefined || !sameSheetName(qualified.sheetName, sheet))) return false;
  const cell = (qualified?.ref ?? ref).replace(/\$/g, "").toUpperCase();
  return cell === `${indexToColumn(col)}${row + 1}`;
}

const SINGLE_CELL = /^(.*!)?(\$?[A-Za-z]+\$?\d+)$/;
const asRange = (ref: string): string => {
  const [, sheet = "", cell] = SINGLE_CELL.exec(ref) ?? [];
  return cell === undefined ? ref : `${sheet}${cell}:${cell}`;
};

const cellName = (sheetPrefix: string, col: number, row: number): string => `${sheetPrefix}${indexToColumn(col)}${row}`;

/** The runs of kept cells along one row, as ranges. */
function rowRuns(sheetPrefix: string, row: number, cols: number[], isSkipped: (ref: string) => boolean): string[] {
  const runs: number[][] = [];
  cols.forEach((col) => {
    if (isSkipped(cellName(sheetPrefix, col, row))) return runs.push([]);
    const last = runs.at(-1);
    return last === undefined ? runs.push([col]) : last.push(col);
  });
  return runs.filter((run) => run.length > 0).map((run) => `${cellName(sheetPrefix, run[0] ?? 0, row)}:${indexToColumn(run.at(-1) ?? 0)}${row}`);
}

/** `ref` as ranges that leave out the cells `isSkipped` names: the reference itself when none is
 *  skipped (or it is no plain reference), else the kept runs row by row, perhaps none. */
export function rangesWithout(ref: string, isSkipped: (cellRef: string) => boolean): string[] {
  const bounds = parseRangeBounds(asRange(ref));
  if (bounds === null) return [ref];
  const { sheetPrefix, startCol, endCol, startRow, endRow } = bounds;
  const cols = Array.from({ length: endCol - startCol + 1 }, (_, index) => startCol + index);
  const rows = Array.from({ length: endRow - startRow + 1 }, (_, index) => startRow + index);
  const anySkipped = rows.some((row) => cols.some((col) => isSkipped(cellName(sheetPrefix, col, row))));
  return anySkipped ? rows.flatMap((row) => rowRuns(sheetPrefix, row, cols, isSkipped)) : [ref];
}

/** The references SUBTOTAL and AGGREGATE were written, without those written empty: the function they
 *  hand them to may read an empty argument as a value (`AVERAGE(3,,6)`), which no reference is. */
export const writtenReferences = (args: string[]): string[] => args.filter((arg) => arg.trim() !== "");
