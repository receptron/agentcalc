/**
 * Whether a call's own answer agrees with the answer of the reference a rewrite would put in its place: the
 * same shape (one value, or a table of the same rows and columns) and the same cell in every place, each read as
 * IFERROR reads it (a number that is not finite as #NUM!): the same value, or errors of one code. A rewrite is kept
 * only when it changes nothing the call itself would answer. Pure.
 */

import { isCellArray } from "./cellArray";
import { finiteOrNum, isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";

/** `cell` as IFERROR reads it: a number that is not finite as #NUM!. */
const readCell = (cell: CellValue | undefined): CellValue | undefined => (typeof cell === "number" ? finiteOrNum(cell) : cell);

/** Whether two cells are the same, read as IFERROR reads them: errors of one code, or the same value. */
function sameCell(left: CellValue | undefined, right: CellValue | undefined): boolean {
  const [readLeft, readRight] = [readCell(left), readCell(right)];
  if (isSpreadsheetErrorValue(readLeft) || isSpreadsheetErrorValue(readRight)) {
    return isSpreadsheetErrorValue(readLeft) && isSpreadsheetErrorValue(readRight) && readLeft.code === readRight.code;
  }
  return Object.is(readLeft, readRight);
}

/** Whether two rows hold the same cells. */
const sameRow = (left: CellValue[], right: CellValue[] | undefined): boolean =>
  right !== undefined && left.length === right.length && left.every((cell, at) => sameCell(cell, right[at]));

/** Whether `callAnswer`, a call's own answer, and `passedAnswer`, its passed reference's, agree. */
export function answersAgree(callAnswer: FormulaValue | null, passedAnswer: FormulaValue | null): boolean {
  if (callAnswer === null || passedAnswer === null) return false;
  if (!isCellArray(callAnswer) || !isCellArray(passedAnswer)) {
    return !isCellArray(callAnswer) && !isCellArray(passedAnswer) && sameCell(callAnswer, passedAnswer);
  }
  return callAnswer.length === passedAnswer.length && callAnswer.every((row, at) => sameRow(row, passedAnswer[at]));
}
