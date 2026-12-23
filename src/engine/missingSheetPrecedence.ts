/**
 * A direct reference to a sheet the workbook lacks is the call's #REF!, ahead of an error an earlier argument answers:
 * a handler that stops at that error never reads the reference, so its answer or failure is checked once it returns.
 * An argument the call reads only when needed (IF's branches, XLOOKUP's if_not_found) keeps the answer.
 */

import { invalidRefError, isFormulaError, type FormulaError } from "./formulaError";
import { readsArgumentWhenNeeded } from "./pieceByPieceCalls";
import { isSpreadsheetErrorValue, spreadsheetError } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

/** A one-cell table as its cell, which is what the formula shows; any other answer as it is. */
const soleValueOf = (answer: FormulaValue): FormulaValue =>
  Array.isArray(answer) && answer.length === 1 && answer[0]?.length === 1 ? (answer[0][0] ?? answer) : answer;

/** The argument naming a missing sheet that turns the error `answer` of a call to `name` into #REF!, if any. Pure. */
export function missingSheetBehindError(
  name: string,
  args: readonly string[],
  answer: FormulaValue,
  namesMissingSheet: (arg: string) => boolean,
): string | undefined {
  if (!isSpreadsheetErrorValue(soleValueOf(answer))) return undefined;
  return args.find((arg, place) => !readsArgumentWhenNeeded(name, place) && namesMissingSheet(arg));
}

/** Throws the #REF! of a missing sheet among a call's arguments when its answer `value` is an error. */
export function refuseMissingSheetBehind(name: string, args: readonly string[], value: FormulaValue, namesMissingSheet: (arg: string) => boolean): void {
  const missing = missingSheetBehindError(name, args, value, namesMissingSheet);
  if (missing !== undefined) throw invalidRefError(missing);
}

/** What `answer` gives, or the formula error it throws. */
function settled(answer: () => FormulaValue): FormulaValue | FormulaError {
  try {
    return answer();
  } catch (failure) {
    if (isFormulaError(failure)) return failure;
    throw failure;
  }
}

/** The call's answer, or the #REF! of a missing sheet among its arguments when the answer is an error. */
export function answeredAheadOfMissingSheet(
  name: string,
  args: readonly string[],
  namesMissingSheet: (arg: string) => boolean,
  answer: () => FormulaValue,
): FormulaValue {
  const outcome = settled(answer);
  refuseMissingSheetBehind(name, args, isFormulaError(outcome) ? spreadsheetError(outcome.display) : outcome, namesMissingSheet);
  if (isFormulaError(outcome)) throw outcome;
  return outcome;
}
