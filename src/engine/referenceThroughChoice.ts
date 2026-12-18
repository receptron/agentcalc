/**
 * The reference an argument names where a function needs the reference itself (`ROW(IF(c,A5))`,
 * `ISREF(CHOOSE(2,A1,B1))`): a choosing call is followed to the argument it answers with, and a call
 * naming a reference (OFFSET, INDIRECT, INDEX) is resolved, until a reference is reached. Pure: the
 * resolving and the choosing are injected, so the choice is the function's own.
 */

import type { ChosenReading } from "./chosenReading";
import { stripOuterParens } from "./outerParens";
import { unionPieces } from "./referenceAreas";
import { isSpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

export interface ReferenceSteps {
  /** The reference a call naming one resolves to, or the error code it resolves to; null for no such call. */
  resolved: (text: string) => string | null;
  /** The argument a choosing call answers with, as written, or the error code deciding it failed with; null
   *  when it is no such call or answers a value. */
  chosen: (text: string) => string | null;
}

export interface ReadingSteps {
  resolved: ReferenceSteps["resolved"];
  /** What a choosing call or LET is read as, or the error code deciding it failed with; null when it is no such call. */
  chosen: (text: string) => ChosenReading | string | null;
}

/** What an argument reads as through its choices: the reference, union or error code it names, with the operand it was
 *  reached from as `written` and, reached through a LET, the LET as `calculatedAs`, whose calculation is its value; the one
 *  value a choosing call answered while it was decided; or the text left to calculate, the argument a choice reached. */
export type ArgumentReading =
  { kind: "reference"; text: string; written: string; calculatedAs?: string } | { kind: "value"; value: CellValue } | { kind: "operand"; text: string };

/** What `arg` reads as, or null for an argument written empty. */
export function readingThrough(arg: string, steps: ReadingSteps): ArgumentReading | null {
  const written = arg.trim();
  if (written === "") return null;
  if (unionPieces(written) !== null) return { kind: "reference", text: written, written };
  const text = stripOuterParens(written).trim();
  const resolved = steps.resolved(text);
  if (resolved !== null) return { kind: "reference", text: resolved, written: text };
  const chosen = steps.chosen(text);
  if (chosen === null) return { kind: "operand", text: written };
  // An error code met while deciding is read again from the choice, as a failed reference is.
  if (typeof chosen === "string") return { kind: "reference", text: chosen, written: text };
  if (chosen.kind === "value") return chosen;
  // A choice reaching an argument written empty (a LET answering nothing) is calculated as the choice itself.
  const further = readingThrough(chosen.text, steps) ?? { kind: "operand", text: written };
  return chosen.unreached === undefined ? further : throughLet(further, chosen.unreached);
}

/** A reading made through a LET's calculation with its names written in tells only what kind of argument the LET is:
 *  a reference or error code it reached (one written as a chosen argument too) stays one, with the LET as what is read
 *  again and what is calculated for its value; anything else is the LET, calculated as written. */
function throughLet(reading: ArgumentReading, letText: string): ArgumentReading {
  if (reading.kind === "reference") return { ...reading, written: letText, calculatedAs: letText };
  if (reading.kind === "operand" && isSpreadsheetError(reading.text)) return { kind: "reference", text: reading.text, written: letText, calculatedAs: letText };
  return { kind: "operand", text: letText };
}

/** The reference, union or error code `arg` names, or null when it names none. */
export function referenceThrough(arg: string, steps: ReferenceSteps): string | null {
  const chosen = (text: string): ChosenReading | string | null => {
    const step = steps.chosen(text);
    return step === null || isSpreadsheetError(step) ? step : { kind: "argument", text: step };
  };
  const reading = readingThrough(arg, { resolved: steps.resolved, chosen });
  return reading?.kind === "reference" ? reading.text : null;
}
