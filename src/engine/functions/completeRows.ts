/**
 * Listwise reading of a table of observations for the multivariate functions: a row is kept only when
 * every one of its cells is a number, and per-row answers are laid back onto the table's rows, a row left
 * out answering blank.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";

export interface CompleteRows {
  /** The kept rows' numbers, each as wide as the table. */
  rows: number[][];
  /** The index in the table of each kept row. */
  kept: number[];
  /** The table's row count, kept or not. */
  height: number;
  /** The table's widest row. */
  width: number;
}

const isNumberRow = (row: readonly CellValue[], width: number): boolean => row.length === width && row.every((cell) => typeof cell === "number");

/** The first error cell of the table, row by row. */
export const firstErrorCell = (grid: CellArray): SpreadsheetError | undefined =>
  grid.flat().find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell));

/** The rows whose every cell is a number (a blank, text or logical leaves its row out); the first error
 *  cell is the answer. */
export function completeRows(grid: CellArray): CompleteRows | SpreadsheetError {
  const failed = firstErrorCell(grid);
  if (failed) return failed;
  const width = grid.reduce((widest, row) => Math.max(widest, row.length), 0);
  const kept = grid.flatMap((row, index) => (isNumberRow(row, width) ? [index] : []));
  const rows = kept.map((index) => (grid[index] ?? []).filter((cell): cell is number => typeof cell === "number"));
  return { rows, kept, height: grid.length, width };
}

// The engine's cap on a table laid out cell by cell: the dense range read fails on a block just past it, and an answer
// laid out on a table's rows past it is refused rather than left to exhaust memory.
const MAX_LAID_OUT_CELLS = 2 ** 27;

/** Whether a table of `height` rows and `width` columns holds more cells than the engine lays out. */
export const isTooLargeToLayOut = (height: number, width: number): boolean => height * width > MAX_LAID_OUT_CELLS;

/** One answer row per table row: the kept rows' answers in place, a blank row of `width` for each other; #NUM!
 *  when that is too large to lay out. */
export function alignedRows(answers: readonly (readonly CellValue[])[], { kept, height }: CompleteRows, width: number): CellArray | SpreadsheetError {
  if (isTooLargeToLayOut(height, width)) return NUM_ERROR;
  const byRow = new Map(kept.map((row, index) => [row, answers[index] ?? []]));
  return Array.from({ length: height }, (_, row) => {
    const answer = byRow.get(row);
    return answer ? [...answer] : Array.from({ length: width }, (): CellValue => "");
  });
}

/** Two tables of the same height side by side: a row is kept only when it is complete in both, its numbers the
 *  left table's then the right one's. */
export function sideBySide(left: CompleteRows, right: CompleteRows): CompleteRows {
  const rightRows = new Map(right.kept.map((row, at) => [row, right.rows[at] ?? []]));
  const joined = left.kept.flatMap((row, at) => {
    const rightNumbers = rightRows.get(row);
    return rightNumbers ? [{ row, numbers: [...(left.rows[at] ?? []), ...rightNumbers] }] : [];
  });
  return { rows: joined.map(({ numbers }) => numbers), kept: joined.map(({ row }) => row), height: left.height, width: left.width + right.width };
}
