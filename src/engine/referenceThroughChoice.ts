/**
 * The reference an argument names where a function needs the reference itself (`ROW(IF(c,A5))`,
 * `ISREF(CHOOSE(2,A1,B1))`): a choosing call is followed to the argument it answers with, and a call
 * naming a reference (OFFSET, INDIRECT, INDEX) is resolved, until a reference is reached. Pure: the
 * resolving and the choosing are injected, so the choice is the function's own.
 */

import { stripOuterParens } from "./outerParens";
import { unionPieces } from "./referenceAreas";
import { isSpreadsheetError } from "./spreadsheet-errors";

export interface ReferenceSteps {
  /** The reference a call naming one resolves to, or the error code it resolves to; null for no such call. */
  resolved: (text: string) => string | null;
  /** The argument a choosing call answers with, as written, or the error code deciding it failed with; null
   *  when it is no such call or answers a value. */
  chosen: (text: string) => string | null;
}

/** The reference, union or error code `arg` names, or null when it names none. */
export function referenceThrough(arg: string, steps: ReferenceSteps): string | null {
  const written = arg.trim();
  if (written === "") return null;
  if (unionPieces(written) !== null) return written;
  const text = stripOuterParens(written).trim();
  const resolved = steps.resolved(text);
  if (resolved !== null) return resolved;
  const chosen = steps.chosen(text);
  if (chosen === null || isSpreadsheetError(chosen)) return chosen;
  return referenceThrough(chosen, steps);
}
