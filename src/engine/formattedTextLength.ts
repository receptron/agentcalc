/**
 * The longest text FIXED, DOLLAR and TEXT write for a number. Excel answers #VALUE! past it, the
 * sign, group separators and decimals counted. Pure: text in, the text or the error out.
 */

import { VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

export const MAX_FORMATTED_TEXT_LENGTH = 255;

/** `written` when it is at most 255 characters long, else #VALUE!; an error passes through. */
export const withinFormattedTextLength = (written: string | SpreadsheetError): string | SpreadsheetError =>
  typeof written === "string" && written.length > MAX_FORMATTED_TEXT_LENGTH ? VALUE_ERROR : written;
