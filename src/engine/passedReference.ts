/**
 * Which calls pass a reference through, as Excel reads them beside a range operator (`A1:IFERROR(B2,1)` is
 * `A1:B2`): IF, IFS, CHOOSE and SWITCH the argument they choose, IFERROR and IFNA their first argument
 * unless its value is the error they catch (then their second), and LET only a plain reference its
 * calculation reaches (plainLetReference.ts). Pure: evaluation and LET's argument count are injected.
 */

import { callParts, chosenArgument, type Evaluate } from "./unionCalls";
import { isCellArray } from "./cellArray";
import { plainLetReference, type TakesLetArguments } from "./plainLetReference";
import { isErrorResult, isSpreadsheetErrorValue, NA_ERROR } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

/** How a passing call is read: its deciding arguments evaluated, and the checks before one is followed. */
export interface PassingReader {
  evaluate: Evaluate;
  /** IFERROR's or IFNA's first argument evaluated with a table kept whole, so a table is told from an error. */
  evaluateKeepingTables: Evaluate;
  /** Whether `text` answers alike each time it is evaluated: a draw (`RAND()`) is not read ahead. */
  answersAlike: (text: string) => boolean;
  takesLetArguments: TakesLetArguments;
}

const FALLBACK_ARGUMENTS = 2;

/** Whether IFERROR or IFNA, named `name`, catches `value`. */
const catches = (name: string, value: FormulaValue | null): boolean =>
  name === "IFERROR" ? isErrorResult(value) : isSpreadsheetErrorValue(value) && value.code === NA_ERROR.code;

/** IFERROR's or IFNA's argument as written: the second when the first's value is the error caught, else
 *  the first; null for a table, which the call decides element by element, for a first argument that may
 *  answer anew when followed after its check, and for a malformed call. */
function fallbackPassed(name: string, args: string[], reader: PassingReader): string | null {
  const first = args[0] ?? "";
  if (args.length !== FALLBACK_ARGUMENTS || !reader.answersAlike(first)) return null;
  const value = reader.evaluateKeepingTables(first);
  if (isCellArray(value)) return null;
  return (catches(name, value) ? args[1] : args[0]) ?? null;
}

/** The argument the call `text`, whole, passes through, as written, one call deep; null for any other text
 *  and when nothing decides. */
export function passedArgument(text: string, reader: PassingReader): string | null {
  const call = callParts(text);
  if (call === null) return null;
  if (call.name === "LET") return reader.answersAlike(text) ? plainLetReference(text, reader.takesLetArguments) : null;
  if (call.name === "IFERROR" || call.name === "IFNA") return fallbackPassed(call.name, call.args, reader);
  return chosenArgument(call.name, call.args, reader.evaluate);
}

/** What `text` passes through, followed through every passing call it reaches, as written; null when
 *  `text` is no passing call, nothing decides, or the argument reached is written empty. */
export function passedThrough(text: string, reader: PassingReader): string | null {
  const passed = passedArgument(text, reader);
  if (passed === null || passed.trim() === "") return null;
  return passedThrough(passed, reader) ?? passed;
}
