/**
 * Whether a call's own answer agrees with the answer of the reference a rewrite would put in its place: the
 * same shape (one value, or a table of the same rows and columns) and the same cell in every place. A rewrite is kept
 * only when it changes nothing the call itself would answer. Pure.
 */

import { isCellArray } from "./cellArray";
import { finiteOrNum, isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";

/** How two cells compare. */
type SameCell = (left: CellValue | undefined, right: CellValue | undefined) => boolean;

/** `cell` as IFERROR reads it: a number that is not finite as #NUM!. */
const readCell = (cell: CellValue | undefined): CellValue | undefined => (typeof cell === "number" ? finiteOrNum(cell) : cell);

/** Whether two cells hold the same value, neither an error as IFERROR reads one. */
const sameValue: SameCell = (left, right) => {
  const [readLeft, readRight] = [readCell(left), readCell(right)];
  return !isSpreadsheetErrorValue(readLeft) && !isSpreadsheetErrorValue(readRight) && Object.is(readLeft, readRight);
};

/** Whether two cells, read as IFERROR reads them, are errors of one code or hold the same value. */
const sameValueOrError: SameCell = (left, right) => {
  const [readLeft, readRight] = [readCell(left), readCell(right)];
  if (isSpreadsheetErrorValue(readLeft) && isSpreadsheetErrorValue(readRight)) return readLeft.code === readRight.code;
  return sameValue(left, right);
};

/** Whether two answers have one shape and the same cell, by `same`, in every place. */
function agreeBy(callAnswer: FormulaValue | null, passedAnswer: FormulaValue | null, same: SameCell): boolean {
  if (callAnswer === null || passedAnswer === null) return false;
  if (!isCellArray(callAnswer) || !isCellArray(passedAnswer)) {
    return !isCellArray(callAnswer) && !isCellArray(passedAnswer) && same(callAnswer, passedAnswer);
  }
  return (
    callAnswer.length === passedAnswer.length &&
    callAnswer.every((row, at) => {
      const other = passedAnswer[at];
      return other !== undefined && row.length === other.length && row.every((cell, column) => same(cell, other[column]));
    })
  );
}

/** Whether `answer` is one value or a table with no error in it. */
export const holdsNoError = (answer: FormulaValue | null): boolean => answersAgree(answer, answer);

/** Whether `callAnswer`, a call's own answer, and `passedAnswer`, its passed reference's, agree, no cell an error: an
 *  error the call answers could have come from elsewhere in it. */
export const answersAgree = (callAnswer: FormulaValue | null, passedAnswer: FormulaValue | null): boolean => agreeBy(callAnswer, passedAnswer, sameValue);

/** As `answersAgree`, errors of one code agreeing: only for a call that answers its reference by its writing alone. */
export const answersAgreeErrorsIncluded = (callAnswer: FormulaValue | null, passedAnswer: FormulaValue | null): boolean =>
  agreeBy(callAnswer, passedAnswer, sameValueOrError);
