/**
 * Which calls pass a reference through, as Excel reads them beside a range operator (`A1:IFERROR(B2,1)` is
 * `A1:B2`): IF, IFS, CHOOSE and SWITCH the argument they choose, IFERROR and IFNA their first argument
 * unless its value is the error they catch (then their second), and LET only a plain reference its
 * calculation reaches (plainLetReference.ts). Pure: evaluation and LET's argument count are injected.
 */

import { callParts, chosenArgument, choosesArgument, type Evaluate } from "./unionCalls";
import { answersAgree, holdsNoError } from "./answersAgree";
import { isCellArray } from "./cellArray";
import { plainLetReference, type TakesLetArguments } from "./plainLetReference";
import { isErrorResult, isSpreadsheetErrorValue, NA_ERROR } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

/** How a passing call is read: its deciding arguments evaluated, and the checks before one is followed. */
export interface PassingReader {
  evaluate: Evaluate;
  /** A text evaluated with a table kept whole (a table of one cell stays a table), so a table is told from a value. */
  evaluateKeepingTables: Evaluate;
  /** Whether `text` may be followed, read from its text before anything is evaluated (followableText.ts). */
  mayBeFollowed: (text: string) => boolean;
  /** Whether `text` may answer a table, read from its text: a table of one error evaluates to that error. */
  mayAnswerTable: (text: string) => boolean;
  takesLetArguments: TakesLetArguments;
}

// An IFERROR or IFNA deciding element by element (its first a table, or a caught first that may be one): it
// passes nothing, and neither does a call it is the first argument of, so its value is never needed for that.
const PER_ELEMENT: unique symbol = Symbol("per element");

/** IFERROR's or IFNA's value as a chain reads it: a value, or that it decides element by element. */
export type FallbackRead = FormulaValue | null | typeof PER_ELEMENT;

/** A chain's one door to evaluation: each text read once per kind, a nested IFERROR or IFNA from its arguments. */
export interface ReadingOnce {
  valueOf: Evaluate;
  /** `evaluateKeepingTables`, an IFERROR or IFNA read from its arguments' reads. */
  readOf: (text: string) => FallbackRead;
  /** `evaluateKeepingTables` of the text whole. */
  wholeOf: Evaluate;
  mayBeFollowed: (text: string) => boolean;
  mayAnswerTable: (text: string) => boolean;
  takesLetArguments: TakesLetArguments;
}

const FALLBACK_ARGUMENTS = 2;

// The calls whose pass is checked against the call's own answer; IF, IFS, CHOOSE and SWITCH pass as on main.
const NEWLY_PASSING: ReadonlySet<string> = new Set(["IFERROR", "IFNA", "LET"]);

/** Whether IFERROR or IFNA, named `name`, catches `value`. */
const catches = (name: string, value: FormulaValue | null): boolean =>
  name === "IFERROR" ? isErrorResult(value) : isSpreadsheetErrorValue(value) && value.code === NA_ERROR.code;

/** IFERROR's or IFNA's argument read as the handler reads it: an omitted one is 0. */
const argumentRead = (text: string | undefined, once: ReadingOnce): FallbackRead => (text === undefined || text.trim() === "" ? 0 : once.readOf(text));

/** `written` when `answer`, its read, holds no error, else null. */
const passedWhenSettled = (written: string | undefined, answer: FallbackRead): string | null =>
  written !== undefined && answer !== PER_ELEMENT && holdsNoError(answer) ? written : null;

/** IFERROR's or IFNA's argument as written: the second when the first's value is the error caught, else
 *  the first; null for a first argument that is or may be a table, which the call decides element by
 *  element, for an argument whose value holds an error, and for a malformed call. The call then answers the
 *  argument it passes, so that value is its agreement check. */
function fallbackPassed(name: string, args: string[], once: ReadingOnce): string | null {
  if (args.length !== FALLBACK_ARGUMENTS) return null;
  const first = argumentRead(args[0], once);
  if (first === PER_ELEMENT || isCellArray(first)) return null;
  if (!catches(name, first)) return passedWhenSettled(args[0], first);
  if (once.mayAnswerTable(args[0] ?? "")) return null;
  return passedWhenSettled(args[1], argumentRead(args[1], once));
}

/** LET's plain reference, when the LET evaluated as it is answers what the reference does. */
function letPassed(text: string, once: ReadingOnce): string | null {
  const passed = plainLetReference(text, once.takesLetArguments);
  return passed !== null && answersAgree(once.wholeOf(text), once.wholeOf(passed)) ? passed : null;
}

/** `passedArgument` read through `once`. */
function passedArgumentOnce(text: string, once: ReadingOnce): string | null {
  const call = callParts(text);
  if (call === null) return null;
  if (!NEWLY_PASSING.has(call.name)) return chosenArgument(call.name, call.args, once.valueOf);
  if (!once.mayBeFollowed(text)) return null;
  return call.name === "LET" ? letPassed(text, once) : fallbackPassed(call.name, call.args, once);
}

/** Whether `text` is a call that passes an argument on. */
function isPassingCall(text: string): boolean {
  const name = callParts(text)?.name ?? "";
  return choosesArgument(name) || NEWLY_PASSING.has(name);
}

/** IFERROR's or IFNA's read from its arguments' reads, as `fallbackPassed` reads them; any other text, an
 *  omitted first argument and a malformed call whole. */
function fallbackRead(text: string, once: ReadingOnce): FallbackRead {
  const call = callParts(text);
  const isFallback = call?.name === "IFERROR" || call?.name === "IFNA";
  if (!isFallback || call.args.length !== FALLBACK_ARGUMENTS || (call.args[0] ?? "").trim() === "") return once.wholeOf(text);
  const first = argumentRead(call.args[0], once);
  if (first === PER_ELEMENT || isCellArray(first)) return PER_ELEMENT;
  if (!catches(call.name, first)) return first;
  return once.mayAnswerTable(call.args[0] ?? "") ? PER_ELEMENT : argumentRead(call.args[1], once);
}

/** `read`, its answers kept for the texts `isSteady` passes, which answer alike each time they are evaluated. */
function remembering<T>(read: (text: string) => T, isSteady: (text: string) => boolean): (text: string) => T {
  const known = new Map<string, { answer: T }>();
  return (text) => {
    const hit = known.get(text);
    if (hit) return hit.answer;
    const answer = read(text);
    if (isSteady(text)) known.set(text, { answer });
    return answer;
  };
}

/** `reader` read through one door, so a nest is evaluated at its core once rather than again at every level. */
export function readingOnce(reader: PassingReader): ReadingOnce {
  const steady = reader.mayBeFollowed;
  const once: ReadingOnce = {
    valueOf: remembering(reader.evaluate, steady),
    wholeOf: remembering(reader.evaluateKeepingTables, steady),
    readOf: remembering((text) => fallbackRead(text, once), steady),
    mayBeFollowed: reader.mayBeFollowed,
    mayAnswerTable: reader.mayAnswerTable,
    takesLetArguments: reader.takesLetArguments,
  };
  return once;
}

/** A chooser's reading past IFERROR, IFNA or LET: the table kept, an element-by-element call read whole. */
function keepingTables(once: ReadingOnce): ReadingOnce {
  const valueOf = (text: string): FormulaValue | null => {
    const read = once.readOf(text);
    return read === PER_ELEMENT ? once.wholeOf(text) : read;
  };
  return { ...once, valueOf };
}

/** What `text` passes on, as written. Once the chain has crossed IFERROR, IFNA or LET (`crossed`), a chooser
 *  decides only on a single value (an array condition answers a table, not a reference), and a passing call
 *  that passes nothing makes the whole chain pass nothing, so no level hands back a call to be read again. */
function reached(text: string, once: ReadingOnce, crossed: boolean): string | null {
  const passed = passedArgumentOnce(text, once);
  if (passed === null || passed.trim() === "") return null;
  if (!crossed && !NEWLY_PASSING.has(callParts(text)?.name ?? "")) return reached(passed, once, false) ?? passed;
  return reached(passed, crossed ? once : keepingTables(once), true) ?? (isPassingCall(passed) ? null : passed);
}

/** The argument the call `text`, whole, passes through, as written, one call deep; null for any other text
 *  and when nothing decides. IFERROR, IFNA and LET are read from their text before anything is evaluated. */
export const passedArgument = (text: string, reader: PassingReader): string | null => passedArgumentOnce(text, readingOnce(reader));

/** What `text` passes through, followed through every passing call it reaches, as written; null when
 *  `text` is no passing call, nothing decides, the argument reached is written empty, or a chooser past an
 *  IFERROR, IFNA or LET decides nothing. */
export const passedThrough = (text: string, reader: PassingReader): string | null => reached(text, readingOnce(reader), false);
