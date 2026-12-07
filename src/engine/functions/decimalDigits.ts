/**
 * The digits DECIMAL reads from its text, as Excel reads them: leading spaces skipped, a `0x` prefix
 * skipped in radix 16, and `#VALUE!` for text longer than 255 characters (spaces counted). Pure.
 */

import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

export const LONGEST_DECIMAL_TEXT = 255;
const HEXADECIMAL_RADIX = 16;
const LEADING_SPACES = /^ +/;
const HEXADECIMAL_PREFIX = /^0x/i;

/** `text` without its leading spaces and, in radix 16, its `0x`/`0X` prefix; `base` is the truncated radix. */
export function decimalDigitText(text: string, base: number): string | SpreadsheetError {
  if (text.length > LONGEST_DECIMAL_TEXT) return VALUE_ERROR;
  const unspaced = text.replace(LEADING_SPACES, "");
  return base === HEXADECIMAL_RADIX ? unspaced.replace(HEXADECIMAL_PREFIX, "") : unspaced;
}
