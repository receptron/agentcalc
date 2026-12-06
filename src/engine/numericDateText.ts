/**
 * Date text with the month written as a number, as Mac ja-JP Excel reads it where en-US Excel
 * reads it otherwise. Three numbers of one or two digits joined by `/` or `-` are year/month/day,
 * the year in its century (`1/2/3` is 2001-02-03, `29-03-15` 2029-03-15), and no other order is
 * tried (`3/15/29` is no date); a last number of three or four digits is no date (`1/2/2026`).
 * Two numbers joined by `/` are month/day of the current year, else day/month (`13/1`), else
 * year/month on the first day when the first number is no month (`31/4` is 1931-04-01, `0/1` no
 * date); a second number of three or four digits is no date (`1/2026`). Four digits then `/`
 * and a month are that month's first day (`2026/1`). Pure.
 */

import { serialOfWrittenDay, writtenYear } from "./writtenDateParts";

/** The serial the text is, `serial: null` when it takes this form but is no date; null when the
 *  text is not of this form and other readers decide. */
export type NumericDateReading = { readonly serial: number | null } | null;

const THREE_NUMBERS = /^(\d{1,2})[-/](\d{1,2})[-/](\d{1,4})$/;
const TWO_NUMBERS = /^(\d{1,2})\s*\/\s*(\d{1,4})$/;
const YEAR_AND_MONTH = /^(\d{4})\s*\/\s*(\d{1,2})$/;
const LONGEST_PART = 2;
const FIRST_DAY = 1;
const MONTHS_PER_YEAR = 12;
// Every year here is written, so no current year stands in for one.
const NO_CURRENT_YEAR = 0;

/** Year/month/day, the year in its century; no date when the day is written with more digits. */
function threeNumbers(year: string, month: string, day: string): number | null {
  if (day.length > LONGEST_PART) return null;
  return serialOfWrittenDay(writtenYear(year, NO_CURRENT_YEAR), Number(month), Number(day));
}

/** Month/day, else day/month, of the current year, else year/month on the first day when the
 *  first number is no month. */
function twoNumbers(first: string, second: string, currentYear: number): number | null {
  if (second.length > LONGEST_PART) return null;
  const [one, two] = [Number(first), Number(second)];
  const monthDay = serialOfWrittenDay(currentYear, one, two) ?? serialOfWrittenDay(currentYear, two, one);
  if (monthDay !== null || one <= MONTHS_PER_YEAR) return monthDay;
  return serialOfWrittenDay(writtenYear(first, NO_CURRENT_YEAR), two, FIRST_DAY);
}

/** How Mac ja-JP Excel reads `text` as a date with a numeric month (see the file comment). */
export function numericDateReading(text: string, currentYear: number): NumericDateReading {
  const [, year = "", month = "", day = ""] = THREE_NUMBERS.exec(text) ?? [];
  if (year !== "") return { serial: threeNumbers(year, month, day) };
  const [, first = "", second = ""] = TWO_NUMBERS.exec(text) ?? [];
  if (first !== "") return { serial: twoNumbers(first, second, currentYear) };
  const [, longYear = "", yearMonth = ""] = YEAR_AND_MONTH.exec(text) ?? [];
  return longYear === "" ? null : { serial: serialOfWrittenDay(Number(longYear), Number(yearMonth), FIRST_DAY) };
}
