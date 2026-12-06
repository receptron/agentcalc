/**
 * A date written without its year, as Excel's month-first reading takes it: `1/13`, `1 / 13`,
 * `Jan 2`, `Jan-2`, `Jan2`, `Sept 2`, `2 Jan`, `26-Jan` fall in the current year. After a month
 * name, a number no day of that month can be is the year instead, on the month's first day:
 * `Jan 32` is 1932-01-01, `Jan 2026` 2026-01-01, `Jan 0` 2000-01-01; a three-digit one is neither.
 * A month by number takes no year so (`2/30` is no date: en-US and ja-JP Excel disagree there). A
 * month name is any three or more letters a full month name starts with. Pure.
 */

import { MONTH_NAMES_FULL } from "./date-utils";
import { serialOfWrittenDay, writtenYear } from "./writtenDateParts";

const FIRST_DAY = 1;
const LONGEST_DAY = 2;
const THREE_DIGITS = 3;
const MONTHS_PER_YEAR = 12;

const NUMERIC_PAIR = /^(\d{1,2})\s*\/\s*(\d{1,4})$/;
const NAMED_MONTH_PAIR = /^([a-z]{3,9})\s*-?\s*(\d{1,4})$/i;
const DAY_NAMED_MONTH_PAIR = /^(\d{1,2})(?:\s+|\s*-\s*)([a-z]{3,9})$/i;

/** The month a name stands for: three or more letters a full month name starts with. */
export function monthOfPrefix(name: string): number | null {
  const lower = name.toLowerCase();
  const index = MONTH_NAMES_FULL.findIndex((month) => month.toLowerCase().startsWith(lower));
  return index === -1 ? null : index + 1;
}

/** The day `written` is in `month` of the current year, else the first of `month` in the year it is. */
function dayOrYear(month: number, written: string, currentYear: number): number | null {
  const day = Number(written);
  const isDay = written.length <= LONGEST_DAY && serialOfWrittenDay(currentYear, month, day) !== null;
  if (isDay) return serialOfWrittenDay(currentYear, month, day);
  return written.length === THREE_DIGITS ? null : serialOfWrittenDay(writtenYear(written, currentYear), month, FIRST_DAY);
}

const monthNumber = (written: string): number | null => {
  const month = Number(written);
  return month >= 1 && month <= MONTHS_PER_YEAR ? month : null;
};

/** The serial of the year-less date `text` is, or null when it is none. */
export function yearlessDateSerial(text: string, currentYear: number): number | null {
  const [, numericMonth = "", numericSecond = ""] = NUMERIC_PAIR.exec(text) ?? [];
  const [, monthName = "", namedSecond = ""] = numericMonth === "" ? (NAMED_MONTH_PAIR.exec(text) ?? []) : [];
  const month = numericMonth !== "" ? monthNumber(numericMonth) : monthName !== "" ? monthOfPrefix(monthName) : null;
  if (month !== null && numericMonth !== "") return numericSecond.length <= LONGEST_DAY ? serialOfWrittenDay(currentYear, month, Number(numericSecond)) : null;
  if (month !== null) return dayOrYear(month, namedSecond, currentYear);
  const [, day = "", dayMonthName = ""] = DAY_NAMED_MONTH_PAIR.exec(text) ?? [];
  const namedMonth = dayMonthName === "" ? null : monthOfPrefix(dayMonthName);
  return namedMonth === null ? null : serialOfWrittenDay(currentYear, namedMonth, Number(day));
}
