/**
 * The parts of a date written as text, turned into a day of Excel's calendar: a year written with
 * two digits or four, and a day that must exist from 1900 through 9999. Pure.
 */

import { isExcelCalendarDay, serialFromCivil } from "./serialCalendar";

const FIRST_YEAR = 1900;
const LAST_YEAR = 9999;
const TWO_DIGIT_YEARS = 100;
const TWENTY_FIRST_CENTURY = 2000;
// Excel reads a two-digit year 00–29 as 2000–2029 and 30–99 as 1930–1999.
const TWO_DIGIT_CENTURY_PIVOT = 30;

/** The serial of a day of Excel's calendar from 1900 through 9999, or null for a day it does not have. */
export function serialOfWrittenDay(year: number, month: number, day: number): number | null {
  if (year < FIRST_YEAR || year > LAST_YEAR || !isExcelCalendarDay(year, month, day)) return null;
  return serialFromCivil(year, month, day);
}

/** The year `written` stands for: `currentYear` when it is left out, a two-digit one in its century. */
export function writtenYear(written: string, currentYear: number): number {
  if (written === "") return currentYear;
  const year = Number(written);
  if (written.length > 2 || year >= TWO_DIGIT_YEARS) return year;
  return year < TWO_DIGIT_CENTURY_PIVOT ? TWENTY_FIRST_CENTURY + year : FIRST_YEAR + year;
}
