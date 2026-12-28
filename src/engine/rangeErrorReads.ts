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
import { selectedScalarOperand } from "./selectedScalarOperand";
import { callAnswersAnew, calledNames, calledNamesAt } from "./answersAlike";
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
  /** Whether the argument names a sheet the workbook may not have (a missing one, or a 3-D span), whose qualifier the
   *  readers inspect: a missing one fails the call whole. */
  readonly namesUnknownSheet: (inner: string) => boolean;
}

// The calls that draw: each evaluation takes the formula's next random numbers.
const DRAWING = new Set(["RAND", "RANDBETWEEN", "RANDARRAY"]);

/** Whether `text` calls a drawing function, a range's end too (`B1:RAND()`), or hands one to a helper by name
 *  (`REDUCE(1,{100},RANDBETWEEN)`). */
export const drawsRandomly = (text: string): boolean => callsDrawing(text) || handsDrawByName(text);

/** Whether `text` calls a drawing function. */
export const callsDrawing = (text: string): boolean => calledNames(blankedLiterals(text)).some((name) => DRAWING.has(name.toUpperCase()));

/** Whether `text` writes a drawing function's bare name, handing it to a helper (`REDUCE(1,{100},RANDBETWEEN)`). */
export const handsDrawByName = (text: string): boolean =>
  writtenNames(blankedLiterals(text)).some((written) => DRAWING.has(written.name.toUpperCase()) && isBareName(written));

/** Whether every call in `text` is a built-in (`isBuiltIn`) answering alike, apart from its draws. */
export function alikeBesideDraws(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  return calledNamesAt(blanked).every(({ name, start }) => {
    const upper = name.toUpperCase();
    return DRAWING.has(upper) || (isBuiltIn(upper) && !callAnswersAnew(blanked, upper, start));
  });
}

/** Whether the range argument `arg` is settled where it is read: it draws, is not decided ahead only for its draws, and is no reference,
 *  union, table or range chain, which the readers read as such. A text naming a sheet the workbook may not have keeps their
 *  path: they inspect its qualifiers (a missing sheet fails the call whole). */
export const settlesWhereRead = (arg: string, tests: SettlingTests): boolean => {
  const inner = drawingInner(arg, tests);
  return inner !== null && !tests.answersTable(inner);
};

/** The range argument `arg` without its brackets, when it draws, is not decided ahead only for its draws, and is no
 *  reference, union, range chain or text naming a sheet the workbook may not have; else null. */
function drawingInner(arg: string, tests: SettlingTests): string | null {
  if (isUnion(arg.trim())) return null;
  const inner = stripOuterParens(arg.trim()).trim();
  if (inner === "" || isSoleReference(inner) || !drawsRandomly(inner) || tests.decidedAhead(inner) || !tests.decidedBesideDraws(inner)) return null;
  return tests.isRangeChain(inner) || tests.namesUnknownSheet(inner) ? null : inner;
}

/** The operand a drawing range argument that may answer a table selects without drawing (`selectedScalarOperand`):
 *  read alone, its error is the argument's, while any other value leaves the argument to the readers. */
export const selectedWithoutDrawing = (arg: string, tests: SettlingTests): string | null => {
  const inner = drawingInner(arg, tests);
  return inner !== null && tests.answersTable(inner) ? selectedScalarOperand(inner) : null;
};

/** What a settled range argument read as: the reference its choice picks, the error it is, a value, or nothing settled
 *  (a choice left unsettled after it drew), which the call reads as written. */
export type Settlement =
  | { readonly kind: "reference"; readonly text: string }
  | { readonly kind: "error"; readonly code: SpreadsheetErrorCode }
  | { readonly kind: "value"; readonly value: CellValue }
  | { readonly kind: "unsettled" };

/** The text a settled argument is written as for the call, or null when it stays as written (`written` writes a value
 *  as the operand reading as it, null for one it cannot write, such as a blank element). */
export function settledText(settlement: Settlement, written: (value: CellValue) => string | null): string | null {
  if (settlement.kind === "reference") return settlement.text;
  if (settlement.kind === "error") return settlement.code;
  return settlement.kind === "value" ? written(settlement.value) : null;
}
