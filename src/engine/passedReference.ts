/**
 * The reference an IFERROR, IFNA or LET beside a range operator passes through, as Excel reads it (`A1:IFERROR(B2,1)`
 * is `A1:B2`). Only these forms are permitted, each read from the call's text (as the engine has written it in by
 * then) before anything is evaluated:
 * - IFERROR or IFNA of two arguments whose first is a plain cell: that cell when the call does not catch its value
 *   (as its handler decides) and the value is no error; when the call catches it, the second argument when that is a
 *   plain reference whose cells hold no error.
 * - LET whose bound values and calculation are plain references or names bound to them (plainLetReference.ts),
 *   when the LET answers what that reference does.
 * Neither is followed when an argument is a reference to a sheet the workbook does not have.
 * Anything else, a nest included, passes nothing here and is read as on main: nothing but plain references is
 * evaluated, so no call inside is read ahead. Pure: evaluation, LET's argument count and the sheet check are injected.
 */

import { callParts, chosenAnswer, type Evaluate } from "./unionCalls";
import { answersAgree, holdsNoError } from "./answersAgree";
import { isSoleRangeReference } from "./spillCandidate";
import { isPlainReference, plainLetReference, type TakesLetArguments } from "./plainLetReference";
import { iferrorOutcome, ifnaOutcome } from "./choiceOutcome";
import { isCellArray } from "./cellArray";
import type { CellValue } from "./types";

/** How a call written directly beside a range operator is read: a plain reference evaluated with a table kept
 *  whole, LET's argument count, and whether an argument is a reference on a sheet the workbook does not have. */
export interface PassingReader {
  evaluateKeepingTables: Evaluate;
  takesLetArguments: TakesLetArguments;
  namesMissingSheet: (text: string) => boolean;
}

const FALLBACK_ARGUMENTS = 2;
const PASSING_DIRECTLY: ReadonlySet<string> = new Set(["IFERROR", "IFNA", "LET"]);

/** Whether `text` is an IFERROR, IFNA or LET call, which only `directlyPassed` reads beside a range operator. */
export const passesDirectly = (text: string): boolean => PASSING_DIRECTLY.has(callParts(text)?.name ?? "");

/** Whether IFERROR or IFNA, named `name`, catches `value`, as its handler decides (choiceOutcome.ts). */
function catches(name: string, value: CellValue | null): boolean {
  const outcome = (name === "IFERROR" ? iferrorOutcome : ifnaOutcome)([], () => value);
  return "at" in outcome;
}

/** Whether `text` is one cell written plainly, perhaps on a sheet. */
const isPlainCell = (text: string): boolean => isPlainReference(text) && !isSoleRangeReference(text);

/** `written`, a plain reference, when its cells hold no error; else null. */
function settled(written: string, reader: PassingReader): string | null {
  return holdsNoError(reader.evaluateKeepingTables(written)) ? written.trim() : null;
}

/** IFERROR's or IFNA's passed argument: its first, a plain cell, unless that holds an error; the second, a plain
 *  reference holding no error, when the first's error is the one caught; else null. */
function fallbackPassed(name: string, args: string[], reader: PassingReader): string | null {
  const [first = "", second = ""] = args;
  if (args.length !== FALLBACK_ARGUMENTS || !isPlainCell(first)) return null;
  const value = reader.evaluateKeepingTables(first);
  if (isCellArray(value)) return null;
  if (!catches(name, value)) return holdsNoError(value) ? first.trim() : null;
  return isPlainReference(second) ? settled(second, reader) : null;
}

/** LET's plain reference, when the LET answers what the reference does. */
function letPassed(text: string, reader: PassingReader): string | null {
  const passed = plainLetReference(text, reader.takesLetArguments);
  if (passed === null) return null;
  return answersAgree(reader.evaluateKeepingTables(text), reader.evaluateKeepingTables(passed)) ? passed : null;
}

/** The reference the IFERROR, IFNA or LET call `text` passes through, as written; null for any other text and
 *  for any such call outside the permitted forms. */
export function directlyPassed(text: string, reader: PassingReader): string | null {
  const call = callParts(text);
  // A reference to a missing sheet is left to main's reading, which keeps its answer.
  if (call === null || call.args.some(reader.namesMissingSheet)) return null;
  if (call.name === "LET") return letPassed(text, reader);
  return call.name === "IFERROR" || call.name === "IFNA" ? fallbackPassed(call.name, call.args, reader) : null;
}

/** What the call `text` beside a range operator passes on, as written: an IFERROR, IFNA or LET by `directlyPassed`,
 *  any other call as on main (`chosenAnswer`, deciding by `evaluate`). */
export const passedThrough = (text: string, reader: PassingReader, evaluate: Evaluate): string | null =>
  passesDirectly(text) ? directlyPassed(text, reader) : chosenAnswer(text, evaluate);
