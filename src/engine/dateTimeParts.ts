/**
 * DATE and TIME from their parts, with Excel's rules for the parts (Microsoft's DATE and TIME
 * pages): each part is truncated to a whole number; a year from 0 through 1899 has 1900 added,
 * and one below 0 or from 10000 on is #NUM!; a time part above 32767, or a time adding up to less
 * than 0, is #NUM!. A month or day far out is read as dateArguments.ts reads it. The day is
 * numbered as Excel numbers it (serialCalendar.ts), so `DATE(1900,2,29)` and `DATE(1900,3,0)` are
 * its 1900-02-29, serial 60.
 */

import { serialFromCivil } from "./serialCalendar";
import { LAST_SERIAL } from "./date-calendar";
import { NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import { dateDayArgument, dateMonthArgument } from "./dateArguments";

const CENTURY_ADDED_BELOW = 1900;
const YEAR_LIMIT = 10000;
const TIME_PART_LIMIT = 32767;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;

/** The year a DATE year argument stands for, or null when Excel rejects it. */
function fullYearOf(year: number): number | null {
  const whole = Math.trunc(year);
  if (whole < 0 || whole >= YEAR_LIMIT) return null;
  return whole < CENTURY_ADDED_BELOW ? whole + CENTURY_ADDED_BELOW : whole;
}

/** DATE: the serial of the day, a month or day past its end rolling over as in Excel. */
export function dateSerialOf(year: number, month: number, day: number): number | SpreadsheetError {
  const fullYear = fullYearOf(year);
  const wholeMonth = dateMonthArgument(month);
  if (fullYear === null || wholeMonth === null) return NUM_ERROR;
  const serial = serialFromCivil(fullYear, wholeMonth, dateDayArgument(day));
  return Number.isFinite(serial) && serial >= 0 && serial <= LAST_SERIAL ? serial : NUM_ERROR;
}

/** TIME: the fraction of a day, past 24 hours wrapping round. */
export function timeFractionOf(hour: number, minute: number, second: number): number | SpreadsheetError {
  const parts = [hour, minute, second].map(Math.trunc);
  if (parts.some((part) => part > TIME_PART_LIMIT)) return NUM_ERROR;
  const [wholeHour = 0, wholeMinute = 0, wholeSecond = 0] = parts;
  const totalSeconds = wholeHour * SECONDS_PER_HOUR + wholeMinute * SECONDS_PER_MINUTE + wholeSecond;
  if (totalSeconds < 0) return NUM_ERROR;
  return (totalSeconds % SECONDS_PER_DAY) / SECONDS_PER_DAY;
}
