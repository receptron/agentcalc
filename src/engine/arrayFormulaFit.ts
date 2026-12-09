/**
 * An array formula's answer fitted to the range it was entered over (Ctrl+Shift+Enter), as Excel fits it:
 * an answer of one row is repeated down the range and one of one column across it, a single value fills
 * it, and a cell past the answer's size in a direction it is not repeated is `#N/A`. Pure.
 */
import { isCellArray } from "./cellArray";
import { NA_ERROR } from "./spreadsheet-errors";
import type { TableShape } from "./arrayExpression";
import type { CellArray, CellValue, FormulaValue } from "./types";

/** The answer's index read for the range's `index`: its only one when it has one, else `index` while inside it. */
const answerIndex = (index: number, answerSize: number): number | null => {
  if (answerSize === 1) return 0;
  return index < answerSize ? index : null;
};

/** The answer's element for the range's cell at `row`, `col`; `#N/A` past its size, or where a ragged row stops short. */
function elementFor(answer: CellArray, width: number, row: number, col: number): CellValue {
  const answerRow = answerIndex(row, answer.length);
  const answerCol = answerIndex(col, width);
  if (answerRow === null || answerCol === null) return NA_ERROR;
  return answer[answerRow]?.[answerCol] ?? NA_ERROR;
}

/** `answer` fitted to a range of `shape`: a table exactly that many rows and columns. */
export function fittedAnswer(answer: FormulaValue, shape: TableShape): CellArray {
  const table = isCellArray(answer) ? answer : [[answer]];
  const width = table.reduce((widest, cells) => Math.max(widest, cells.length), 0);
  return Array.from({ length: shape.rows }, (_, row) => Array.from({ length: shape.columns }, (__, col) => elementFor(table, width, row, col)));
}
