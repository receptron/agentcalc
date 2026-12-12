/**
 * OFFSET's reference: one written, or the one a call answers (`INDEX(B1:B2,1)`, `XLOOKUP(…)`, `TAKE(…)`),
 * which Excel reads as the reference written in its place. Pure: the reading of a call is injected.
 */

import type { RangeBounds } from "./formulaRefs";
import { referenceBounds } from "./referenceArithmetic";
import { isSoleReference } from "./spillCandidate";
import { isSpreadsheetError, spreadsheetError, type SpreadsheetError } from "./spreadsheet-errors";
import type { ReferenceOf } from "./referenceOf";

/** The bounds of `text` when it is one reference (a union is none); null otherwise. */
const soleBounds = (text: string): RangeBounds | null => (isSoleReference(text) ? referenceBounds(text) : null);

/** The bounds OFFSET moves from: `reference` written, else the one reference the call it is answers, or the
 *  error that call names. Null when it names no one reference (a value, a union): OFFSET's #VALUE!. */
export function offsetBase(reference: string, referenceOf?: ReferenceOf): RangeBounds | SpreadsheetError | null {
  const written = soleBounds(reference);
  if (written !== null) return written;
  const named = referenceOf?.(reference) ?? null;
  if (named === null) return null;
  return isSpreadsheetError(named) ? spreadsheetError(named) : soleBounds(named);
}
