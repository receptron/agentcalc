/**
 * The weekend argument of NETWORKDAYS.INTL and WORKDAY.INTL (Microsoft's pages): a number — 1 (or
 * left out) Saturday and Sunday, 2 Sunday and Monday … 7 Friday and Saturday, 11 Sunday alone …
 * 17 Saturday alone — or seven 0s and 1s from Monday, 1 for a day off. Another number is #NUM!, a
 * malformed string #VALUE!. Every day off ("1111111") is read here: NETWORKDAYS.INTL counts 0 over
 * it, and WORKDAY.INTL, for which Microsoft calls it invalid, answers #VALUE!. An error as the
 * weekend is not passed on: Mac Excel 365 answers #NUM! for it in WORKDAY.INTL and #VALUE! in
 * NETWORKDAYS.INTL, whatever the error.
 */

import { SATURDAY_AND_SUNDAY, type Weekend } from "./date-calendar";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

const DAYS_PER_WEEK = 7;
const FIRST_PAIR_TYPE = 1;
const LAST_PAIR_TYPE = 7;
const FIRST_SINGLE_TYPE = 11;
const LAST_SINGLE_TYPE = 17;
// Type 1's pair starts on Saturday (JS 6); each type after it starts a day later.
const FIRST_PAIR_START = 6;
const MASK = /^[01]{7}$/;

/** The days off a weekend number names, or null for a number that names none. */
function weekendOfNumber(type: number): Weekend | null {
  if (Number.isInteger(type) && type >= FIRST_PAIR_TYPE && type <= LAST_PAIR_TYPE) {
    const first = (FIRST_PAIR_START + type - FIRST_PAIR_TYPE) % DAYS_PER_WEEK;
    return new Set([first, (first + 1) % DAYS_PER_WEEK]);
  }
  if (Number.isInteger(type) && type >= FIRST_SINGLE_TYPE && type <= LAST_SINGLE_TYPE) return new Set([type - FIRST_SINGLE_TYPE]);
  return null;
}

/** The days off seven 0s and 1s name, Monday first; null when the text is not such a mask. */
function weekendOfMask(mask: string): Weekend | null {
  if (!MASK.test(mask)) return null;
  const off = [...mask].flatMap((flag, index) => (flag === "1" ? [(index + 1) % DAYS_PER_WEEK] : []));
  return new Set(off);
}

/** The error each .INTL function answers for an error given as its weekend. */
export const WORKDAY_WEEKEND_ERROR: SpreadsheetError = NUM_ERROR;
export const NETWORKDAYS_WEEKEND_ERROR: SpreadsheetError = VALUE_ERROR;

/** The weekend `value` names, or the error Excel answers for it (`errorAnswer` for an error value).
 *  A blank is the default. */
export function weekendOf(value: CellValue, errorAnswer: SpreadsheetError): Weekend | SpreadsheetError {
  if (isSpreadsheetErrorValue(value)) return errorAnswer;
  if (value === "" || value === null || value === undefined) return SATURDAY_AND_SUNDAY;
  if (typeof value === "string") {
    const weekend = weekendOfMask(value);
    return weekend ?? VALUE_ERROR;
  }
  return weekendOfNumber(Math.trunc(Number(value))) ?? NUM_ERROR;
}
