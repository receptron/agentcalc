/**
 * Text that holds a date, a time of day, or both: what DATEVALUE and TIMEVALUE read. A time is
 * `h:mm`, `h:mm:ss` (seconds may have a fraction) or `h AM`, with AM / PM in any case; an hour runs
 * 0–23 without AM / PM and 1–12 with it, minutes and seconds 0–59. A date is read as Microsoft's
 * DATEVALUE page describes — through 9999-12-31, a month by its name or number, the year left out
 * meaning the current one (`5-JUL`) — and otherwise as a cell's text is (`dateSerialFromText`).
 */

import { dateArgument, dateSerialFromText } from "./dateText";
import type { SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";
import { dateToSerial, MONTH_NAMES_FULL, MONTH_NAMES_SHORT } from "./date-utils";

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;
const HOURS_PER_HALF_DAY = 12;
const LAST_HOUR = 23;
const LAST_MINUTE = 59;

// The time at the end of the text, and what stands before it.
const TIME_AT_END = /(?:^|\s)(\d{1,2})(?::(\d{1,2})(?::(\d{1,2}(?:\.\d+)?))?)?\s*([ap]m)?$/i;

interface Clock {
  hour: number;
  minute: number;
  second: number;
  meridiem: string | undefined;
}

/** The hour on a 24-hour clock, or null when it is out of range. */
function hourOfDay({ hour, meridiem }: Clock): number | null {
  if (meridiem === undefined) return hour <= LAST_HOUR ? hour : null;
  if (hour < 1 || hour > HOURS_PER_HALF_DAY) return null;
  const isAfternoon = meridiem.toLowerCase() === "pm";
  return (hour % HOURS_PER_HALF_DAY) + (isAfternoon ? HOURS_PER_HALF_DAY : 0);
}

/** The clock time as a fraction of a day, or null when a part is out of range. */
function fractionOf(clock: Clock): number | null {
  const hour = hourOfDay(clock);
  if (hour === null || clock.minute > LAST_MINUTE || clock.second >= SECONDS_PER_MINUTE) return null;
  return (hour * SECONDS_PER_HOUR + clock.minute * SECONDS_PER_MINUTE + clock.second) / SECONDS_PER_DAY;
}

/** The time at the end of `text` and the text before it, or null when it ends in no time. A bare
 *  number is no time: it needs a `:` or AM / PM. */
function splitTime(text: string): { fraction: number; before: string } | null {
  const match = TIME_AT_END.exec(text);
  const [whole, hour, minute, second, meridiem] = match ?? [];
  if (match === null || whole === undefined || hour === undefined) return null;
  if (minute === undefined && meridiem === undefined) return null;
  const fraction = fractionOf({ hour: Number(hour), minute: Number(minute ?? 0), second: Number(second ?? 0), meridiem });
  return fraction === null ? null : { fraction, before: text.slice(0, match.index).trim() };
}

const FIRST_YEAR = 1900;
const LAST_YEAR = 9999;
const MONTHS_PER_YEAR = 12;
const TWO_DIGIT_YEARS = 100;
// Excel reads a two-digit year 00–29 as 2000–2029 and 30–99 as 1930–1999.
const TWO_DIGIT_CENTURY_PIVOT = 30;

export interface DateReading {
  preferDDMMYYYY: boolean;
  /** The year a date written without one stands in. */
  currentYear: number;
}

/** The serial of a calendar day from 1900 through 9999, or null for a day no calendar has. */
function serialOfDay(year: number, month: number, day: number): number | null {
  if (year < FIRST_YEAR || year > LAST_YEAR || month < 1 || month > MONTHS_PER_YEAR || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 ? dateToSerial(date) : null;
}

const fullYear = (written: string, currentYear: number): number => {
  if (written === "") return currentYear;
  const year = Number(written);
  if (written.length > 2 || year >= TWO_DIGIT_YEARS) return year;
  return year < TWO_DIGIT_CENTURY_PIVOT ? 2000 + year : FIRST_YEAR + year;
};

function monthOfName(name: string): number | null {
  const lower = name.toLowerCase();
  const index = [MONTH_NAMES_SHORT, MONTH_NAMES_FULL].map((names) => names.findIndex((month) => month.toLowerCase() === lower)).find((found) => found >= 0);
  return index === undefined ? null : index + 1;
}

const ISO_DATE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const NUMERIC_DATE = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/;
const DAY_NAMED_MONTH = /^(\d{1,2})[-\s]([a-z]{3,9})\.?(?:[-\s,]+(\d{2}|\d{4}))?$/i;
const NAMED_MONTH_DAY = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/i;

/** A date written with its month as a number: year first (ISO), or month and day in the reading's order. */
function numericDate(text: string, { preferDDMMYYYY, currentYear }: DateReading): number | null {
  const [, isoYear = "", isoMonth = "", isoDay = ""] = ISO_DATE.exec(text) ?? [];
  if (isoYear !== "") return serialOfDay(Number(isoYear), Number(isoMonth), Number(isoDay));
  const [, first = "", second = "", year = ""] = NUMERIC_DATE.exec(text) ?? [];
  if (first === "") return null;
  const dayFirst = Number(first) > MONTHS_PER_YEAR || (preferDDMMYYYY && Number(second) <= MONTHS_PER_YEAR);
  const [month, day] = dayFirst ? [second, first] : [first, second];
  return serialOfDay(fullYear(year, currentYear), Number(month), Number(day));
}

/** A date written with its month by name, the year perhaps left out: `22-June-2000`, `5-JUL`, `Jul 5, 2000`. */
function namedMonthDate(text: string, { currentYear }: DateReading): number | null {
  const [, day = "", monthName = "", year = ""] = DAY_NAMED_MONTH.exec(text) ?? [];
  const [, otherName = "", otherDay = "", otherYear = ""] = day === "" ? (NAMED_MONTH_DAY.exec(text) ?? []) : [];
  const month = monthOfName(day === "" ? otherName : monthName);
  if (month === null) return null;
  return day === "" ? serialOfDay(fullYear(otherYear, currentYear), month, Number(otherDay)) : serialOfDay(fullYear(year, currentYear), month, Number(day));
}

/** The serial of the date `text` is, by DATEVALUE's forms first and then a cell's. */
function dateOf(text: string, reading: DateReading): number | null {
  return numericDate(text, reading) ?? namedMonthDate(text, reading) ?? dateSerialFromText(text, reading.preferDDMMYYYY);
}

/** DATEVALUE: the serial of the date `text` holds, a time after it left out; null when none. */
export function dateValueOf(text: string, reading: DateReading): number | null {
  const trimmed = text.trim();
  const dateText = splitTime(trimmed)?.before ?? trimmed;
  if (dateText === "") return null;
  const serial = dateOf(dateText, reading);
  return serial === null ? null : Math.floor(serial);
}

/** TIMEVALUE: the fraction of a day of the time `text` holds, a date before it left out; null
 *  when it holds no time, or what stands before the time is no date. */
export function timeValueOf(text: string, reading: DateReading): number | null {
  const time = splitTime(text.trim());
  if (time === null) return null;
  return time.before === "" || dateOf(time.before, reading) !== null ? time.fraction : null;
}

/** A date and time written as text, as one serial: a time alone (`12:45`), or after a date
 *  (`7/18/2011 7:45`); null when `text` holds no time, or what stands before it is no date. */
export function dateTimeValueOf(text: string, reading: DateReading): number | null {
  const time = timeValueOf(text, reading);
  return time === null ? null : (dateValueOf(text, reading) ?? 0) + time;
}

/** How dates are read now: day-first or not, and the year a date written without one falls in. */
export const readingNow = (preferDDMMYYYY = false, now: Date = new Date()): DateReading => ({ preferDDMMYYYY, currentYear: now.getFullYear() });

/** A date or time function's argument: a date written as text is that date, a date and time or a
 *  time alone is that serial, and anything else reads as a number does (#VALUE! for other text). */
export function dateTimeArgument(value: CellValue, reading: DateReading): number | SpreadsheetError {
  if (typeof value !== "string") return dateArgument(value, reading.preferDDMMYYYY);
  return dateSerialFromText(value, reading.preferDDMMYYYY) ?? dateTimeValueOf(value, reading) ?? dateArgument(value, reading.preferDDMMYYYY);
}
