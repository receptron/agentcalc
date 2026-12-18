/**
 * Which calls pass a reference through, as Excel reads them beside a range operator (`A1:IFERROR(B2,1)` is
 * `A1:B2`): IF, IFS, CHOOSE and SWITCH the argument they choose, IFERROR and IFNA their first argument
 * unless its value is the error they catch (then their second), and LET only a plain reference its
 * calculation reaches (plainLetReference.ts). Pure: evaluation and LET's argument count are injected.
 */

import { callParts, chosenArgument, choosesArgument, type Evaluate } from "./unionCalls";
import { holdsNoError } from "./answersAgree";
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
  /** Whether the call `call`, evaluated as it is, answers what `passed` does (answersAgree.ts). */
  agrees: (call: string, passed: string) => boolean;
}

const FALLBACK_ARGUMENTS = 2;

// The calls whose pass is checked against the call's own answer; IF, IFS, CHOOSE and SWITCH pass as on main.
const NEWLY_PASSING: ReadonlySet<string> = new Set(["IFERROR", "IFNA", "LET"]);

/** Whether IFERROR or IFNA, named `name`, catches `value`. */
const catches = (name: string, value: FormulaValue | null): boolean =>
  name === "IFERROR" ? isErrorResult(value) : isSpreadsheetErrorValue(value) && value.code === NA_ERROR.code;

/** `written` when `answer`, its value, holds no error, else null. */
const passedWhenSettled = (written: string | undefined, answer: FormulaValue | null): string | null =>
  written !== undefined && holdsNoError(answer) ? written : null;

/** IFERROR's or IFNA's argument as written: the second when the first's value is the error caught, else
 *  the first; null for a first argument that is or may be a table, which the call decides element by
 *  element, for an argument whose value holds an error, and for a malformed call. The call then answers the
 *  argument it passes, so that value is its agreement check; evaluating the call again would read the first
 *  argument twice at every level of a nest. */
function fallbackPassed(name: string, args: string[], reader: PassingReader): string | null {
  if (args.length !== FALLBACK_ARGUMENTS) return null;
  const first = reader.evaluateKeepingTables(args[0] ?? "");
  if (isCellArray(first)) return null;
  if (!catches(name, first)) return passedWhenSettled(args[0], first);
  if (reader.mayAnswerTable(args[0] ?? "")) return null;
  return passedWhenSettled(args[1], reader.evaluateKeepingTables(args[1] ?? ""));
}

/** LET's plain reference, when the LET evaluated as it is answers what the reference does. */
function letPassed(text: string, reader: PassingReader): string | null {
  const passed = plainLetReference(text, reader.takesLetArguments);
  return passed !== null && reader.agrees(text, passed) ? passed : null;
}

/** The argument the call `text`, whole, passes through, as written, one call deep; null for any other text
 *  and when nothing decides. IFERROR, IFNA and LET are read from their text before anything is evaluated. */
export function passedArgument(text: string, reader: PassingReader): string | null {
  const call = callParts(text);
  if (call === null) return null;
  if (!NEWLY_PASSING.has(call.name)) return chosenArgument(call.name, call.args, reader.evaluate);
  if (!reader.mayBeFollowed(text)) return null;
  return call.name === "LET" ? letPassed(text, reader) : fallbackPassed(call.name, call.args, reader);
}

/** Whether `text` is a call that passes an argument on. */
function isPassingCall(text: string): boolean {
  const name = callParts(text)?.name ?? "";
  return choosesArgument(name) || NEWLY_PASSING.has(name);
}

/** What `passed`, reached through IFERROR, IFNA or LET, passes on: past them a chooser decides only on a
 *  single value (an array condition answers a table, not a reference), and one that decides nothing passes
 *  nothing, so the chain is not left ending in a call main would read as written. */
function passedOnAfterCheck(passed: string, reader: PassingReader): string | null {
  const keepingTables: PassingReader = { ...reader, evaluate: reader.evaluateKeepingTables };
  return passedThrough(passed, keepingTables) ?? (isPassingCall(passed) ? null : passed);
}

/** What `text` passes through, followed through every passing call it reaches, as written; null when
 *  `text` is no passing call, nothing decides, or the argument reached is written empty. */
export function passedThrough(text: string, reader: PassingReader): string | null {
  const passed = passedArgument(text, reader);
  if (passed === null || passed.trim() === "") return null;
  if (!NEWLY_PASSING.has(callParts(text)?.name ?? "")) return passedThrough(passed, reader) ?? passed;
  return passedOnAfterCheck(passed, reader);
}
