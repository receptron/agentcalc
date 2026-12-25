/**
 * A range argument that draws and is not evaluated ahead of the call (`SUMIF(IF(TRUE,1/0,RAND()),1)`) is settled once,
 * by position, where the call would read it first: the reference its choice picks, the error it is, or the one value it
 * answers written in its place, so no reader evaluates it again and an error keeps its place among the call's errors.
 * Pure: the evaluator supplies the tests and the reading.
 */
import { stripOuterParens } from "./outerParens";
import { isUnion } from "./referenceAreas";
import { isSoleReference } from "./spillCandidate";
import { isBareName, writtenNames } from "./calledText";
import { blankedLiterals } from "./percentOperator";
import { picksAsOperand } from "./tableChoices";
import { answersAnew, calledNames } from "./answersAlike";
import type { SpreadsheetErrorCode } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** What deciding whether a range argument is settled where it is read asks. */
export interface SettlingTests {
  /** Whether the argument is evaluated ahead of the call for its error (`RangeReading.decidedAhead`). */
  readonly decidedAhead: (inner: string) => boolean;
  /** Whether the argument would be decided ahead were its draws answering alike: nothing else in it, such as the clock
   *  or an unknown name, keeps it from being evaluated ahead. */
  readonly decidedBesideDraws: (inner: string) => boolean;
  /** Whether the argument may answer a table, which the range readers evaluate themselves. */
  readonly answersTable: (inner: string) => boolean;
  /** Whether the argument is one range chain with an operand that is no reference, read as a range. */
  readonly isRangeChain: (inner: string) => boolean;
  /** Whether the argument names a sheet, whose qualifier the readers inspect (a missing one fails the call whole). */
  readonly namesSheet: (inner: string) => boolean;
}

// The calls that draw: each evaluation takes the formula's next random numbers.
const DRAWING = new Set(["RAND", "RANDBETWEEN", "RANDARRAY"]);

/** Whether `text` calls a drawing function, a range's end too (`B1:RAND()`), or hands one to a helper by name
 *  (`REDUCE(1,{100},RANDBETWEEN)`). */
export function drawsRandomly(text: string): boolean {
  const blanked = blankedLiterals(text);
  if (calledNames(blanked).some((name) => DRAWING.has(name.toUpperCase()))) return true;
  return writtenNames(blanked).some((written) => DRAWING.has(written.name.toUpperCase()) && isBareName(written));
}

/** Whether every call in `text` is a built-in (`isBuiltIn`) answering alike, apart from its draws. */
export const alikeBesideDraws = (text: string, isBuiltIn: (name: string) => boolean): boolean =>
  calledNames(blankedLiterals(text)).every((name) => {
    const upper = name.toUpperCase();
    return DRAWING.has(upper) || (isBuiltIn(upper) && !answersAnew(upper));
  });

/** Whether the range argument `arg` is settled where it is read: it draws, is not decided ahead only for its draws, and is no reference,
 *  union or range chain, which the readers read as such, nor a table other than a choice deciding by its conditions,
 *  whose chosen table is handed to the readers unread. A text naming a sheet keeps their path: they inspect its
 *  qualifiers (a missing sheet fails the call whole). */
export const settlesWhereRead = (arg: string, tests: SettlingTests): boolean => {
  if (isUnion(arg.trim())) return false;
  const inner = stripOuterParens(arg.trim()).trim();
  if (inner === "" || isSoleReference(inner) || !drawsRandomly(inner) || tests.decidedAhead(inner) || !tests.decidedBesideDraws(inner)) return false;
  return (!tests.answersTable(inner) || picksAsOperand(inner, tests.answersTable)) && !tests.isRangeChain(inner) && !tests.namesSheet(inner);
};

/** What a settled range argument read as: the reference its choice picks, the operand that may answer a table its
 *  choice picks (for the call to read), the error it is, a value, or nothing settled (a choice left unsettled after it
 *  drew), which the call reads as written. */
export type Settlement =
  | { readonly kind: "reference" | "operand"; readonly text: string }
  | { readonly kind: "error"; readonly code: SpreadsheetErrorCode }
  | { readonly kind: "value"; readonly value: CellValue }
  | { readonly kind: "unsettled" };

/** The text a settled argument is written as for the call, or null when it stays as written (`written` writes a value
 *  as the operand reading as it, null for one it cannot write, such as a blank element). */
export function settledText(settlement: Settlement, written: (value: CellValue) => string | null): string | null {
  if (settlement.kind === "reference" || settlement.kind === "operand") return settlement.text;
  if (settlement.kind === "error") return settlement.code;
  return settlement.kind === "value" ? written(settlement.value) : null;
}
