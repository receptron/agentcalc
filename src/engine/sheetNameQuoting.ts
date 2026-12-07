/**
 * When a reference Excel writes puts its sheet name in quotes. ADDRESS quotes a name the formula
 * reader would take for something other than a sheet, judged on the whole name: one that only
 * begins like a reference stays bare (`Z1S1`, `XFE01`, `A0`). CELL("address") writes the book
 * before the sheet (`[Book1]A1!$A$1`), where no name reads as a reference, so it quotes only a
 * name outside the bare run. Pure.
 */

import { isCellReferenceName, isLogicalName } from "./boundNames";
import { UNQUOTED_SHEET_NAME } from "./sheetReference";

const BARE_RUN = new RegExp(`^${UNQUOTED_SHEET_NAME}$`, "u");
// A lone row or column letter is a whole row or column in R1C1 notation, and `R<n>K<n>` reads as a
// reference in every locale of Excel, not only where K is the column letter.
const OTHER_REFERENCE_SHAPE = /^(?:[RC]|R\d+K\d+)$/i;

const inQuotes = (name: string): string => `'${name.replaceAll("'", "''")}'`;

/** Whether `name` leaves the run a sheet name may be written in bare: letters, digits, `_`, `.`, not opening with a digit or `.`. */
const leavesBareRun = (name: string): boolean => !BARE_RUN.test(name);

/** Whether ADDRESS writes `name` in quotes. */
export const sheetNameNeedsQuotes = (name: string): boolean =>
  leavesBareRun(name) || isCellReferenceName(name) || OTHER_REFERENCE_SHAPE.test(name) || isLogicalName(name);

/** A sheet name as ADDRESS writes it: in quotes, any quote in it doubled, when it needs them. */
export const quotedSheetName = (name: string): string => (sheetNameNeedsQuotes(name) ? inQuotes(name) : name);

/** A sheet name as CELL("address") writes it after its book: in quotes only outside the bare run. */
export const quotedSheetNameAfterBook = (name: string): string => (leavesBareRun(name) ? inQuotes(name) : name);
