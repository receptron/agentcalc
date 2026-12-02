/**
 * IF, IFS, IFERROR, IFNA, CHOOSE and SWITCH answer the reference they choose, as in Excel, so an empty
 * cell chosen reads as empty where emptiness is read (`IF(TRUE,D1)&"!"` is "!"), not as its value 0.
 * Pure: evaluation and emptiness are injected.
 */

import { stripOuterParens } from "./condition";
import { iferrorOutcome, ifnaOutcome } from "./choiceOutcome";
import { blankedLiterals } from "./percentOperator";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { callParts, chosenAnswer, type Evaluate } from "./unionCalls";
import { isCellArray } from "./cellArray";
import type { CellArray, CellValue } from "./types";

const FALLBACK_ARGUMENTS = 2;

type IsCellEmpty = (ref: string) => boolean;

type CallParts = NonNullable<ReturnType<typeof callParts>>;

/** The choosing call `text` is, whole (LET aside, whose names stand for values): its name and its arguments; or null. */
function choosingCall(text: string): CallParts | null {
  const call = callParts(text);
  return call === null || call.name === "LET" ? null : call;
}

/** The one cell `text` references, perhaps in brackets, or null for anything else. */
export function soleCell(text: string): string | null {
  const inner = stripOuterParens(text.trim()).trim();
  return isSoleReference(inner) && !isSoleRangeReference(inner) ? inner : null;
}

/** Whether an argument of the call, or of a choosing call inside it, is an empty cell's reference: only
 *  then can the call answer one, so no other call is evaluated here. */
function mayAnswerBlank(call: CallParts, isCellEmpty: IsCellEmpty): boolean {
  return call.args.some((arg) => {
    const cell = soleCell(arg);
    if (cell !== null) return isCellEmpty(cell);
    const inner = choosingCall(arg);
    return inner !== null && mayAnswerBlank(inner, isCellEmpty);
  });
}

// A first value this reading takes as deciding nothing: a table answers one per element, and an empty
// or non-finite value has always been read here as no error to catch.
const decidesNothing = (value: CellValue | undefined): boolean =>
  value === null || value === undefined || (typeof value === "number" && !Number.isFinite(value));

/** IFERROR's or IFNA's argument as written: the first, unless its value is the error caught. An empty
 *  cell the first answers is never an error, so it is found without evaluating the first whole, whose
 *  branches not taken are then never read. */
function fallbackAnswer({ name, args }: CallParts, evaluate: Evaluate, isCellEmpty: IsCellEmpty): string | null {
  if (args.length !== FALLBACK_ARGUMENTS) return null;
  const blank = answeredBlank(args[0] ?? "", evaluate, isCellEmpty);
  if (blank !== null) return blank;
  const value = evaluate(args[0] ?? "");
  if (isCellArray(value) || decidesNothing(value)) return null;
  const outcome = (name === "IFERROR" ? iferrorOutcome : ifnaOutcome)(args, () => value);
  return "at" in outcome ? (args[outcome.at] ?? null) : null;
}

/** The argument the call answers with, as written, or null when nothing decides. */
function answeredText(call: CallParts, text: string, evaluate: Evaluate, isCellEmpty: IsCellEmpty): string | null {
  const answer = call.name === "IFERROR" || call.name === "IFNA" ? fallbackAnswer(call, evaluate, isCellEmpty) : chosenAnswer(text, evaluate);
  return answer === null || answer.trim() === "" ? null : answer;
}

/** The empty cell `text` answers, through choosing calls, as its reference; null for anything else. */
function answeredBlank(text: string, evaluate: Evaluate, isCellEmpty: IsCellEmpty): string | null {
  const cell = soleCell(text);
  if (cell !== null) return isCellEmpty(cell) ? cell : null;
  const call = choosingCall(text);
  const answer = call === null ? null : answeredText(call, text, evaluate, isCellEmpty);
  return answer === null ? null : answeredBlank(answer, evaluate, isCellEmpty);
}

// Each answers anew every time it is evaluated (a draw, the clock), so a call holding one is never
// evaluated ahead of the call itself: RAND's draws are counted per formula, and an extra one shifts them.
const ANSWERS_ANEW = new Set(["RAND", "RANDBETWEEN", "RANDARRAY", "NOW", "TODAY"]);
const CALL_NAME = /([A-Za-z_][\w.]*)\s*\(/g;

/** What reading a choosing call ahead of time needs: evaluation, which cells are empty, and which
 *  function names are built in (a workbook function may answer differently each time). */
export interface BlankChoiceReader {
  evaluate: Evaluate;
  isCellEmpty: IsCellEmpty;
  isBuiltIn: (name: string) => boolean;
}

/** Whether `text` answers alike each time it is evaluated: it calls only built-in functions that do
 *  not answer anew. */
function evaluatesAlike(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const names = Array.from(blankedLiterals(text).matchAll(CALL_NAME), (match) => (match[1] ?? "").toUpperCase());
  return names.every((name) => isBuiltIn(name) && !ANSWERS_ANEW.has(name));
}

// A deciding argument not read ahead stands as a table: every chooser reads a table there as deciding
// nothing ahead (one per element), so the call is left to be evaluated as written.
const NOT_READ_AHEAD: CellArray = [];

/** `evaluate` for the deciding arguments only when each answers alike when evaluated again, as the
 *  call itself evaluates it after this. */
const readAhead =
  (evaluate: Evaluate, isBuiltIn: (name: string) => boolean): Evaluate =>
  (text) =>
    evaluatesAlike(text, isBuiltIn) ? evaluate(text) : NOT_READ_AHEAD;

/** The empty cell the choosing call `text` answers, as its reference (`IF(TRUE,D1)` → `D1` when D1 is
 *  empty), or null: for any other call, for a filled cell chosen, and when nothing decides, a deciding
 *  argument that may answer differently when evaluated again included. */
export function blankChosen(text: string, { evaluate, isCellEmpty, isBuiltIn }: BlankChoiceReader): string | null {
  const call = choosingCall(text);
  if (call === null || !mayAnswerBlank(call, isCellEmpty)) return null;
  return answeredBlank(text, readAhead(evaluate, isBuiltIn), isCellEmpty);
}
