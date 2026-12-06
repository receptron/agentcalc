/**
 * EPOCHTODATE, from Google Sheets: a Unix timestamp as a date serial in UTC.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

const MILLISECONDS_PER_DAY = 86_400_000;
// The serial of 1970-01-01, the Unix epoch (Google: "EPOCHTODATE(0,2)" shows 1/1/1970 0:00:00).
const EPOCH_SERIAL = 25_569;
// Unit 1 is seconds, 2 milliseconds, 3 microseconds: the decimal places that turn each into milliseconds.
const DECIMAL_SHIFT_TO_MILLISECONDS: Readonly<Record<number, number>> = { 1: 3, 2: 0, 3: -3 };
// A non-negative number's shortest decimal form: whole digits, fraction digits, exponent.
const DECIMAL_FORM = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;

/** The whole part of a non-negative number with its decimal point moved `shift` places, read from
 *  its shortest decimal form, so 1.001 moves to exactly 1001 and 1.00099999999999 to 1000. */
export function shiftedWholePart(value: number, shift: number): number {
  const match = DECIMAL_FORM.exec(String(value));
  if (match === null) return Math.trunc(value * 10 ** shift);
  const [, whole = "", fraction = "", exponent = "0"] = match;
  const point = whole.length + Number(exponent) + shift;
  return point <= 0 ? 0 : Number((whole + fraction).slice(0, point).padEnd(point, "0"));
}

/** The serial of `timestamp` in `unit`; fractional milliseconds are dropped, as Google documents.
 *  A negative timestamp or another unit is #NUM!. */
export function epochSerial(timestamp: number, unit: number): number | SpreadsheetError {
  const shift = DECIMAL_SHIFT_TO_MILLISECONDS[unit];
  if (shift === undefined || timestamp < 0 || !Number.isFinite(timestamp)) return NUM_ERROR;
  return shiftedWholePart(timestamp, shift) / MILLISECONDS_PER_DAY + EPOCH_SERIAL;
}
