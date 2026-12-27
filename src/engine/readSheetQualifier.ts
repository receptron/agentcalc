/**
 * The sheet a text read where a range is read is taken on. A sheet-qualified reference or union is taken on the sheet it
 * names. A calculation (`IF(TRUE,1,S!A1)`) is no reference, so it is read on the formula's own sheet, as the same
 * calculation naming a cell there is, when every sheet it names exists; one naming a missing sheet or a 3-D span keeps
 * its first qualifier, as before. Pure: whether a sheet exists is injected.
 */

import { isUnion } from "./referenceAreas";
import { splitSheetReference, type SheetQualifiedReference } from "./sheetReference";
import { isSoleReference } from "./spillCandidate";
import { namesOnlyKnownSheets } from "./valueCallRangeEnd";

/** The sheet and reference `text` is read on, or null where it is read on the formula's own sheet. */
export function readSheetQualifier(text: string, isSheet: (name: string) => boolean): SheetQualifiedReference | null {
  const qualified = splitSheetReference(text);
  if (qualified === null) return null;
  const trimmed = text.trim();
  const isCalculation = !isSoleReference(trimmed) && !isUnion(trimmed);
  return isCalculation && namesOnlyKnownSheets(text, isSheet) ? null : qualified;
}
