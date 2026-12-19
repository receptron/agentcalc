/**
 * Whether a call's own answer agrees with the answer of the reference a rewrite would put in its place: the
 * same shape (one value, or a table of the same rows and columns) and the same value in every cell, none an
 * error or a number that is not finite. A rewrite is kept only when it changes nothing the call itself would answer. Pure.
 */

import { isCellArray } from "./cellArray";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";

/** Whether `cell` is an error as IFERROR reads one: an error value, or a number that is not finite. */
const isErrorCell = (cell: CellValue | undefined): boolean => isSpreadsheetErrorValue(cell) || (typeof cell === "number" && !Number.isFinite(cell));

/** Whether two cells hold the same value, neither an error. */
const sameCell = (left: CellValue | undefined, right: CellValue | undefined): boolean => !isErrorCell(left) && !isErrorCell(right) && Object.is(left, right);

/** Whether two rows hold the same cells. */
const sameRow = (left: CellValue[], right: CellValue[] | undefined): boolean =>
  right !== undefined && left.length === right.length && left.every((cell, at) => sameCell(cell, right[at]));

/** Whether `answer` is one value or a table with no error in it. */
export const holdsNoError = (answer: FormulaValue | null): boolean => answersAgree(answer, answer);

/** Whether `callAnswer`, a call's own answer, and `passedAnswer`, its passed reference's, agree. */
export function answersAgree(callAnswer: FormulaValue | null, passedAnswer: FormulaValue | null): boolean {
  if (callAnswer === null || passedAnswer === null) return false;
  if (!isCellArray(callAnswer) || !isCellArray(passedAnswer)) {
    return !isCellArray(callAnswer) && !isCellArray(passedAnswer) && sameCell(callAnswer, passedAnswer);
  }
  return callAnswer.length === passedAnswer.length && callAnswer.every((row, at) => sameRow(row, passedAnswer[at]));
}
