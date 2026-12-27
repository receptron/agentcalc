/**
 * The sheet a text read where a range is read is taken on. A sheet-qualified reference or union is taken on the sheet it
 * names. A calculation (`IF(TRUE,1,S!A1)`) is no reference, so it is read on the formula's own sheet, as the same
 * calculation naming a cell there is, when every sheet it names exists and calculating it again changes nothing; one
 * naming a missing sheet or a 3-D span, or one that draws, keeps its first qualifier, as before, so it is not calculated
 * an extra time here. Pure: whether a sheet exists and whether a text calculates alike again are injected.
 */

import { isUnion } from "./referenceAreas";
import { splitSheetReference, type SheetQualifiedReference } from "./sheetReference";
import { isSoleReference } from "./spillCandidate";
import { namesOnlyKnownSheets } from "./valueCallRangeEnd";
import { blankedLiterals } from "./percentOperator";

const QUALIFIED_CALL = /!\s*[A-Za-z_][\w.]*\s*\(/;

/** Whether `text` writes a sheet qualifier before a call (`'S'!RAND()`), which names no reference to read anywhere. */
export const qualifiesACall = (text: string): boolean => QUALIFIED_CALL.test(blankedLiterals(text));

/** What reading a qualifier needs to know: whether a sheet exists, and whether a text calculates alike however often
 *  it is calculated (no draw, clock, callback or chart). */
export interface QualifierReading {
  isSheet: (name: string) => boolean;
  calculatesAlikeAgain: (text: string) => boolean;
}

/** The sheet and reference `text` is read on, or null where it is read on the formula's own sheet. */
export function readSheetQualifier(text: string, reading: QualifierReading): SheetQualifiedReference | null {
  const qualified = splitSheetReference(text);
  if (qualified === null) return null;
  const trimmed = text.trim();
  const isCalculation = !isSoleReference(trimmed) && !isUnion(trimmed);
  const readsOnOwnSheet = isCalculation && !qualifiesACall(trimmed) && namesOnlyKnownSheets(text, reading.isSheet);
  return readsOnOwnSheet && reading.calculatesAlikeAgain(trimmed) ? null : qualified;
}
