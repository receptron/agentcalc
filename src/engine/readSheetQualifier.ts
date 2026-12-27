/**
 * The sheet a text read where a range is read is taken on. A sheet-qualified reference or union is taken on the sheet it
 * names. A calculation (`IF(TRUE,1,S!A1)`) is no reference, so it is read on the formula's own sheet, as the same
 * calculation naming a cell there is, when it names sheets plainly (`namesSheetsPlainly`) and calculating it again
 * changes nothing; any other keeps its first qualifier, as before, so it is not calculated an extra time here. Pure: whether a sheet exists and whether a text calculates alike again are injected.
 */

import { isUnion } from "./referenceAreas";
import { splitSheetReference, type SheetQualifiedReference } from "./sheetReference";
import { isSoleReference } from "./spillCandidate";
import { namesOnlyKnownSheets } from "./valueCallRangeEnd";
import { blankedLiterals } from "./percentOperator";
import { writesUnion } from "./unionArguments";

const SHEET_MARK = "!";

// Forms after which no plain cell or range of a known sheet is read: a call, a space, a sheet-to-sheet range.
const MALFORMED_QUALIFIERS = [/!\s*[A-Za-z_][\w.]*\s*\(/, /!\s/, /:\s*(?:'[^']*'|[^\s:!(),'"]+)!/];
// An error literal ending in `!`, which a rewrite writes for a reference it could not form (`S!A1:T!A2` → #VALUE!).
const ERROR_LITERAL_BANG = /#(?:REF|VALUE|NULL|DIV\/0)!/i;

/** Whether `text` holds an error literal ending in `!`, which may stand for a reference a rewrite could not form. */
const holdsErrorLiteralBang = (text: string): boolean => ERROR_LITERAL_BANG.test(blankedLiterals(text));

/** Whether every sheet `text` names (none at all included) is one the workbook has, qualifying a plain cell or range: no qualified call
 *  (`'S'!RAND()`), spaced qualifier, 3-D span, sheet-to-sheet range or union, all failing as before. */
export function namesSheetsPlainly(text: string, isSheet: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  if (!blanked.includes(SHEET_MARK)) return true;
  if (MALFORMED_QUALIFIERS.some((form) => form.test(blanked))) return false;
  return !writesUnion(text) && namesOnlyKnownSheets(text, isSheet);
}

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
  const readsOnOwnSheet = isCalculation && !holdsErrorLiteralBang(trimmed) && namesSheetsPlainly(trimmed, reading.isSheet);
  return readsOnOwnSheet && reading.calculatesAlikeAgain(trimmed) ? null : qualified;
}
