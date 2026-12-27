/**
 * IF, IFS, IFERROR, IFNA, CHOOSE and SWITCH answer the reference they choose, as in Excel, so an empty
 * cell chosen reads as empty where emptiness is read (`IF(TRUE,D1)&"!"` is "!"), not as its value 0.
 * LET answers its calculation, read with its names written in (`LET(x,D1,x)&"!"` is "!"), and INDEX,
 * OFFSET and INDIRECT answer the cell they pick (`INDEX(D1:D3,3)&"!"` is "!" when D3 is empty).
 * Pure: evaluation, emptiness and the reference a call picks are injected.
 */

import { stripOuterParens } from "./outerParens";
import { iferrorOutcome, ifnaOutcome } from "./choiceOutcome";
import { blankedLiterals } from "./percentOperator";
import { evaluatesAlike } from "./answersAlike";
import { handedDrawStarts } from "./drawnOperands";
import { closingBracket } from "./referenceCalls";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { callParts, chosenAnswer, letWrittenInPlace, type Evaluate, type InPlaceWriting } from "./unionCalls";
import { isCellArray } from "./cellArray";
import { isFormulaError } from "./formulaError";
import type { CellArray, CellValue } from "./types";

const FALLBACK_ARGUMENTS = 2;

type IsCellEmpty = (ref: string) => boolean;

/** What the reading needs: which cells are empty, which may be before anything spills into them, and how a LET's
 *  names are written in place. */
interface Cells extends InPlaceWriting {
  isCellEmpty: IsCellEmpty;
  // Telling a cell's emptiness calculates what could spill into it, so a cell the call does not choose is only sketched.
  mayBeCellEmpty?: IsCellEmpty | undefined;
  // IFERROR's first argument, where it answers no table, reads a cell whose emptiness cannot be told as filled.
  untoldCaught?: boolean | undefined;
}

type CallParts = NonNullable<ReturnType<typeof callParts>>;

/** The choosing call or LET call `text` is, whole: its name and its arguments; or null. */
const choosingCall = (text: string): CallParts | null => callParts(text);

// What a value a LET binds is written as while only the references its calculation reaches are looked
// for: any number serves, as a value written in is never a cell.
const STAND_IN: Evaluate = () => 0;

/** The one cell `text` references, perhaps in brackets, or null for anything else. */
export function soleCell(text: string): string | null {
  const inner = stripOuterParens(text.trim()).trim();
  return isSoleReference(inner) && !isSoleRangeReference(inner) ? inner : null;
}

const REFERENCE_CALL = /^(?:INDEX|OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY)\s*\(/i;

/** Whether `text`, whole, is an INDEX, OFFSET or INDIRECT call: a call that answers a reference. */
const isReferenceCall = (text: string): boolean => {
  const inner = stripOuterParens(text.trim()).trim();
  const match = REFERENCE_CALL.exec(inner);
  return match !== null && closingBracket(blankedLiterals(inner), match[0].length - 1) === inner.length - 1;
};

/** The one cell `text` references, written or picked by an INDEX, OFFSET or INDIRECT call; or null. */
function cellOf(text: string, cells: Cells): string | null {
  const written = soleCell(text);
  if (written !== null || !isReferenceCall(text)) return written;
  const picked = cells.referenceOf?.(stripOuterParens(text.trim()).trim()) ?? null;
  return picked === null ? null : soleCell(picked);
}

/** Whether `text` is a cell's reference that may be empty, a call that picks a cell, or a choosing call with one
 *  among its arguments, or a LET whose calculation is: only then can the call answer one, so no other call is evaluated
 *  here. Where `mayBeCellEmpty` is given, a cell in a branch not taken settles no spill. */
function mayAnswerBlank(text: string, cells: Cells): boolean {
  if (isReferenceCall(text)) return cells.referenceOf !== undefined;
  const cell = soleCell(text);
  if (cell !== null) return (cells.mayBeCellEmpty ?? cells.isCellEmpty)(cell);
  const call = choosingCall(text);
  if (call === null) return false;
  if (call.args.some((arg, at) => mayAnswerBlank(arg, caughtAt(call, at, cells)))) return true;
  const sketch = call.name === "LET" ? letWrittenInPlace(text, STAND_IN, cells) : null;
  return sketch !== null && mayAnswerBlank(sketch, { ...cells, untoldCaught: false });
}

/** `cells` for the argument at `at` of `call`: where `untoldCaught`, the first argument, answering no table, of an
 *  IFERROR that is the text read catches the #REF! of a cell whose emptiness cannot be told (on a sheet the workbook
 *  lacks), so there such a cell is read as filled, answering its error, never a blank. Below that call nothing is caught,
 *  as the lifted INDEX and MATCH read ahead only past an IFERROR that is the whole argument (caughtFirstArguments.ts). */
function caughtAt({ name, args }: CallParts, at: number, cells: Cells): Cells {
  if (!cells.untoldCaught) return cells;
  const below = { ...cells, untoldCaught: false };
  if (name !== "IFERROR" || at !== 0 || cells.mayAnswerTable(args[0] ?? "")) return below;
  const { isCellEmpty, mayBeCellEmpty } = below;
  return { ...below, isCellEmpty: filledWhereUntold(isCellEmpty), mayBeCellEmpty: mayBeCellEmpty && filledWhereUntold(mayBeCellEmpty) };
}

const filledWhereUntold =
  (isEmpty: IsCellEmpty): IsCellEmpty =>
  (ref) => {
    try {
      return isEmpty(ref);
    } catch (failure) {
      if (isFormulaError(failure)) return false;
      throw failure;
    }
  };

// A first value this reading takes as deciding nothing: a table answers one per element, and an empty
// or non-finite value has always been read here as no error to catch.
const decidesNothing = (value: CellValue | null | undefined): boolean =>
  value === null || value === undefined || (typeof value === "number" && !Number.isFinite(value));

/** IFERROR's or IFNA's argument as written: the first, unless its value is the error caught. An empty
 *  cell the first answers is never an error, so it is found without evaluating the first whole, whose
 *  branches not taken are then never read. */
function fallbackAnswer({ name, args }: CallParts, evaluate: Evaluate, cells: Cells): string | null {
  if (args.length !== FALLBACK_ARGUMENTS) return null;
  const blank = answeredBlank(args[0] ?? "", evaluate, caughtAt({ name, args }, 0, cells));
  if (blank !== null) return blank;
  const value = evaluate(args[0] ?? "");
  if (isCellArray(value) || decidesNothing(value)) return null;
  const outcome = (name === "IFERROR" ? iferrorOutcome : ifnaOutcome)(args, () => value);
  return "at" in outcome ? (args[outcome.at] ?? null) : null;
}

/** The argument the call answers with, as written (a LET's calculation with its names written in), or null when nothing decides. */
function answeredText(call: CallParts, text: string, evaluate: Evaluate, cells: Cells): string | null {
  if (call.name === "LET") return letWrittenInPlace(text, evaluate, cells);
  const answer = call.name === "IFERROR" || call.name === "IFNA" ? fallbackAnswer(call, evaluate, cells) : chosenAnswer(text, evaluate);
  return answer === null || answer.trim() === "" ? null : answer;
}

/** The empty cell `text` answers, through choosing calls, as its reference; null for anything else. */
function answeredBlank(text: string, evaluate: Evaluate, cells: Cells): string | null {
  const cell = cellOf(text, cells);
  if (cell !== null) return cells.isCellEmpty(cell) ? cell : null;
  const call = choosingCall(text);
  const answer = call === null ? null : answeredText(call, text, evaluate, cells);
  return answer === null ? null : answeredBlank(answer, evaluate, cells.untoldCaught ? { ...cells, untoldCaught: false } : cells);
}

/** What reading a choosing call ahead of time needs: evaluation, which cells are empty, and which
 *  function names are built in (a workbook function may answer differently each time). */
export interface BlankChoiceReader extends Cells {
  evaluate: Evaluate;
  isBuiltIn: (name: string) => boolean;
}

/** Whether the LET call `call` answers alike each time it is evaluated: a name it binds, called
 *  (`f(1)` with f a LAMBDA), is no workbook function. */
export function letEvaluatesAlike(text: string, args: string[], isBuiltIn: (name: string) => boolean): boolean {
  const bound = new Set(args.filter((_, at) => at % 2 === 0).map((name) => name.trim().toUpperCase()));
  return evaluatesAlike(text, (name) => isBuiltIn(name) || bound.has(name));
}

// A deciding argument not read ahead stands as a table: every chooser reads a table there as deciding
// nothing ahead (one per element), so the call is left to be evaluated as written.
const NOT_READ_AHEAD: CellArray = [];

/** `evaluate` for the deciding arguments only when each answers alike when evaluated again, as the
 *  call itself evaluates it after this: a draw handed to a helper by name answers anew too. */
const readAhead =
  (evaluate: Evaluate, isBuiltIn: (name: string) => boolean): Evaluate =>
  (text) =>
    evaluatesAlike(text, isBuiltIn) && handedDrawStarts(text).size === 0 ? evaluate(text) : NOT_READ_AHEAD;

/** The empty cell the choosing call or the INDEX, OFFSET or INDIRECT call `text` answers, as its
 *  reference (`IF(TRUE,D1)` → `D1` when D1 is empty), or null: for any other call, for a filled cell
 *  chosen, and when nothing decides, a deciding argument that may answer differently when evaluated
 *  again included. */
export function blankChosen(text: string, { evaluate, isBuiltIn, ...cells }: BlankChoiceReader): string | null {
  if ((choosingCall(text) === null && !isReferenceCall(text)) || !mayAnswerBlank(text, cells)) return null;
  return answeredBlank(text, readAhead(evaluate, isBuiltIn), cells);
}
