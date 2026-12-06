/**
 * EPOCHTODATE, from Google Sheets: a Unix timestamp as a date serial in UTC.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

const MILLISECONDS_PER_DAY = 86_400_000;
const SIGNIFICANT_DIGITS = 15;
// The serial of 1970-01-01, the Unix epoch (Google: "EPOCHTODATE(0,2)" shows 1/1/1970 0:00:00).
const EPOCH_SERIAL = 25_569;
const MILLISECONDS_PER_SECOND = 1000;
const MICROSECONDS_PER_MILLISECOND = 1000;
// Unit 1 is seconds, 2 milliseconds, 3 microseconds: a timestamp in each, as milliseconds.
const IN_MILLISECONDS: Readonly<Record<number, (timestamp: number) => number>> = {
  1: (seconds) => seconds * MILLISECONDS_PER_SECOND,
  2: (milliseconds) => milliseconds,
  3: (microseconds) => microseconds / MICROSECONDS_PER_MILLISECOND,
};

/** The serial of `timestamp` in `unit`; fractional milliseconds are dropped, as Google documents.
 *  A negative timestamp or another unit is #NUM!. */
export function epochSerial(timestamp: number, unit: number): number | SpreadsheetError {
  const inMilliseconds = IN_MILLISECONDS[unit];
  if (inMilliseconds === undefined || timestamp < 0 || !Number.isFinite(timestamp)) return NUM_ERROR;
  // Rounded to the digits a double holds first, so 1.001 seconds is 1001 ms and not 1000.9999….
  const milliseconds = Math.trunc(Number(inMilliseconds(timestamp).toPrecision(SIGNIFICANT_DIGITS)));
  return milliseconds / MILLISECONDS_PER_DAY + EPOCH_SERIAL;
}
