/**
 * The sheet a text read where a range is read is taken on. A sheet-qualified reference or union is taken on the sheet it
 * names. A calculation (`IF(TRUE,1,S!A1)`) is no reference, so it is read on the formula's own sheet, as the same
 * calculation naming a cell there is, when it names sheets plainly (`namesSheetsPlainly`) and calculating it again
 * changes nothing; any other keeps its first qualifier, as before, so it is not calculated an extra time here. Pure: whether a sheet exists and whether a text calculates alike again are injected.
 */

import { isUnion } from "./referenceAreas";
import { splitSheetReference, type SheetQualifiedReference } from "./sheetReference";
import { isSoleReference } from "./spillCandidate";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { blankedLiterals } from "./percentOperator";
import { writesUnion } from "./unionArguments";

const SHEET_MARK = "!";
const RANGE_OR_SHEET = /[:!]/;
const QUOTE = "'";
const ERROR_LITERAL = new RegExp(SPREADSHEET_ERRORS.map((code) => code.replace(/[/?]/g, "\\$&")).join("|"), "gi");
// A sheet, quoted or plain ASCII, qualifying a cell or a range of cells written at once, nothing glued to it and no call.
const QUALIFIED_REFERENCE =
  /(?<![\w.:'!$\u0080-\uffff])('(?:[^']|'')+'|[A-Za-z_][\w.]*)!\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?(?![\w.(:!$\u0080-\uffff])(?!\s*\()/g;

/** `blanked` with its error literals written as a number, whose `!` qualifies no sheet. */
const withoutErrors = (blanked: string): string => blanked.replace(ERROR_LITERAL, "0");

/** The sheet name a qualifier spells, its quotes taken off. */
const sheetNameOf = (written: string): string => (written.startsWith(QUOTE) ? written.slice(1, -1).replaceAll(QUOTE + QUOTE, QUOTE) : written);

/** Whether `text` names a sheet outside its literals and error literals. */
export const namesASheet = (text: string): boolean => withoutErrors(blankedLiterals(text)).includes(SHEET_MARK);

/** Whether `text` writes a `!` inside a literal, where a split in the text read on its own sheet may differ. */
const holdsLiteralMark = (text: string): boolean => text.split(SHEET_MARK).length !== blankedLiterals(text).split(SHEET_MARK).length;

/** Whether `text` holds an error literal, which a rewrite writes for a reference it could not form (`S!A1:T!A2`). */
const holdsErrorLiteral = (text: string): boolean => withoutErrors(blankedLiterals(text)) !== blankedLiterals(text);

/** Whether every sheet `text` names is one the workbook has, each qualifying a cell or a range of cells written at once,
 *  in a text with no other range, no union, no error literal and no `!` in a literal; a text naming no sheet passes. Anything else (a
 *  qualified call, a spaced qualifier, a 3-D span, a range across sheets or to a computed end) fails as before. */
export function namesSheetsPlainly(text: string, isSheet: (name: string) => boolean): boolean {
  if (!namesASheet(text)) return true;
  if (holdsErrorLiteral(text) || holdsLiteralMark(text) || writesUnion(text)) return false;
  const blanked = blankedLiterals(text);
  // Literals are blanked in place, so a quoted name is read back from `text` at the same span.
  const sheets = [...blanked.matchAll(QUALIFIED_REFERENCE)].map((match) => sheetNameOf(text.slice(match.index, match.index + (match[1] ?? "").length)));
  return !RANGE_OR_SHEET.test(blanked.replace(QUALIFIED_REFERENCE, "0")) && sheets.every(isSheet);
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
  const readsOnOwnSheet = isCalculation && namesASheet(trimmed) && namesSheetsPlainly(trimmed, reading.isSheet);
  return readsOnOwnSheet && reading.calculatesAlikeAgain(trimmed) ? null : qualified;
}
