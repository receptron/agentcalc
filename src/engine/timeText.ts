/**
 * Text that holds a date, a time of day, or both: what DATEVALUE, TIMEVALUE and VALUE read. A time
 * is `h:mm`, `h:mm:ss` (seconds may have a fraction) or `h AM`; AM / PM, or just A / P, in any case
 * after a space, a dot after it allowed; an hour runs 0–23 without AM / PM and 0–12 with it (`0 PM`
 * is noon), minutes and seconds 0–59; or `8時30分` (`japaneseTimeFraction`). A date is read as
 * Microsoft's DATEVALUE page describes — through 9999-12-31, a month by its name or number, the year
 * left out meaning the current one (`5-JUL`, `yearlessDateSerial`) — as Japanese text
 * (`japaneseDateSerial`), and otherwise as a cell's text is (`dateSerialFromText`). Full-width
 * letters and digits read as their ASCII forms.
 */

import { dateSerialFromText } from "./dateText";
import { parseDate } from "./date-parser";
import { MONTH_NAMES_FULL, MONTH_NAMES_SHORT } from "./date-utils";
import { serialOfWrittenDay, writtenYear } from "./writtenDateParts";
import { yearlessDateSerial } from "./yearlessDate";
import { japaneseDateSerial, japaneseTimeFraction } from "./japaneseDateText";
import { halfWidthAscii } from "./widthText";
import { fitsValueTextLength } from "./decimalText";

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;
const HOURS_PER_HALF_DAY = 12;
const LAST_HOUR = 23;
const LAST_MINUTE = 59;

// The time at the end of the text, and what stands before it.
const TIME_AT_END = /(?:^|\s)(\d{1,2})(?::(\d{1,2})(?::(\d{1,2}(?:\.\d+)?))?)?(?:\s+([ap])m?(?:\s*\.)?)?$/i;

interface Clock {
  hour: number;
  minute: number;
  second: number;
  meridiem: string | undefined;
}

/** The hour on a 24-hour clock, or null when it is out of range. */
function hourOfDay({ hour, meridiem }: Clock): number | null {
  if (meridiem === undefined) return hour <= LAST_HOUR ? hour : null;
  if (hour > HOURS_PER_HALF_DAY) return null;
  const isAfternoon = meridiem.toLowerCase() === "p";
  return (hour % HOURS_PER_HALF_DAY) + (isAfternoon ? HOURS_PER_HALF_DAY : 0);
}

/** The clock time as a fraction of a day, or null when a part is out of range. */
function fractionOf(clock: Clock): number | null {
  const hour = hourOfDay(clock);
  if (hour === null || clock.minute > LAST_MINUTE || clock.second >= SECONDS_PER_MINUTE) return null;
  return (hour * SECONDS_PER_HOUR + clock.minute * SECONDS_PER_MINUTE + clock.second) / SECONDS_PER_DAY;
}

/** The time at the end of `text` and the text before it, or null when it ends in no time. A bare
 *  number is no time: it needs a `:` or AM / PM. A Japanese time stands alone. */
function splitTime(text: string): { fraction: number; before: string } | null {
  const japanese = japaneseTimeFraction(text);
  if (japanese !== null) return { fraction: japanese, before: "" };
  const match = TIME_AT_END.exec(text);
  const [whole, hour, minute, second, meridiem] = match ?? [];
  if (match === null || whole === undefined || hour === undefined) return null;
  if (minute === undefined && meridiem === undefined) return null;
  const fraction = fractionOf({ hour: Number(hour), minute: Number(minute ?? 0), second: Number(second ?? 0), meridiem });
  return fraction === null ? null : { fraction, before: text.slice(0, match.index).trim() };
}

const MONTHS_PER_YEAR = 12;

export interface DateReading {
  preferDDMMYYYY: boolean;
  /** The year a date written without one stands in. */
  currentYear: number;
}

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
  if (isoYear !== "") return serialOfWrittenDay(Number(isoYear), Number(isoMonth), Number(isoDay));
  const [, first = "", second = "", year = ""] = NUMERIC_DATE.exec(text) ?? [];
  if (first === "") return null;
  const dayFirst = Number(first) > MONTHS_PER_YEAR || (preferDDMMYYYY && Number(second) <= MONTHS_PER_YEAR);
  const [month, day] = dayFirst ? [second, first] : [first, second];
  return serialOfWrittenDay(writtenYear(year, currentYear), Number(month), Number(day));
}

/** A date written with its month by name, the year perhaps left out: `22-June-2000`, `5-JUL`, `Jul 5, 2000`. */
function namedMonthDate(text: string, { currentYear }: DateReading): number | null {
  const [, day = "", monthName = "", year = ""] = DAY_NAMED_MONTH.exec(text) ?? [];
  const [, otherName = "", otherDay = "", otherYear = ""] = day === "" ? (NAMED_MONTH_DAY.exec(text) ?? []) : [];
  const month = monthOfName(day === "" ? otherName : monthName);
  if (month === null) return null;
  return day === ""
    ? serialOfWrittenDay(writtenYear(otherYear, currentYear), month, Number(otherDay))
    : serialOfWrittenDay(writtenYear(year, currentYear), month, Number(day));
}

/** A year-less date: a month and day by number in the month-first reading only, by name in either. */
const yearlessDate = (text: string, { preferDDMMYYYY, currentYear }: DateReading): number | null =>
  preferDDMMYYYY && /^\d/.test(text) ? null : yearlessDateSerial(text, currentYear);

/** The serial of the date `text` is: DATEVALUE's forms, a year-less one, Japanese text, then a cell's. */
function dateOf(text: string, reading: DateReading): number | null {
  const named = yearlessDate(text, reading) ?? namedMonthDate(text, reading);
  return numericDate(text, reading) ?? named ?? japaneseDateSerial(text, reading.currentYear) ?? dateSerialFromText(text, reading.preferDDMMYYYY);
}

// A date written in kanji takes no time after it (`2026年1月1日 1:30` is no value).
const KANJI_DATE_MARK = /[年月日]/;

/** The serial of the date written before a time, or null when it is none. */
const dateBeforeTime = (text: string, reading: DateReading): number | null => (KANJI_DATE_MARK.test(text) ? null : dateOf(text, reading));

const IDEOGRAPHIC_SPACE = "\u3000";

/** `text` as the date and time reader sees it, full-width forms in ASCII and spaces trimmed; null
 *  for text too long, or one opening with an ideographic space, which Excel reads as no value. */
function readableText(text: string): string | null {
  if (!fitsValueTextLength(text) || text.startsWith(IDEOGRAPHIC_SPACE)) return null;
  return halfWidthAscii(text).trim();
}

/** DATEVALUE: the serial of the date `text` holds, a time after it left out; null when none. */
export function dateValueOf(text: string, reading: DateReading): number | null {
  const readable = readableText(text);
  if (readable === null || readable === "") return null;
  const time = splitTime(readable);
  const serial = time === null ? dateOf(readable, reading) : time.before === "" ? null : dateBeforeTime(time.before, reading);
  return serial === null ? null : Math.floor(serial);
}

/** TIMEVALUE: the fraction of a day of the time `text` holds, a date before it left out; null
 *  when it holds no time, or what stands before the time is no date. */
export function timeValueOf(text: string, reading: DateReading): number | null {
  const readable = readableText(text);
  const time = readable === null ? null : splitTime(readable);
  if (time === null) return null;
  return time.before === "" || dateBeforeTime(time.before, reading) !== null ? time.fraction : null;
}

/** A date and time written as text, as one serial: a time alone (`12:45`), or after a date
 *  (`7/18/2011 7:45`); null when `text` holds no time, or what stands before it is no date. */
export function dateTimeValueOf(text: string, reading: DateReading): number | null {
  const time = timeValueOf(text, reading);
  return time === null ? null : (dateValueOf(text, reading) ?? 0) + time;
}

/** A date alone as VALUE and arithmetic read it: as a cell's text is (`parseDate`), year-less, or
 *  Japanese; not DATEVALUE's wider forms (`2026/1`, `2 Jan, 2026`), which VALUE refuses. */
function valueDateOf(text: string, reading: DateReading): number | null {
  const readable = readableText(text);
  if (readable === null) return null;
  return parseDate(readable, reading.preferDDMMYYYY) ?? yearlessDate(readable, reading) ?? japaneseDateSerial(readable, reading.currentYear);
}

/** A date, a date and time, or a time alone written as text, as VALUE reads it into one serial;
 *  null when it is none. */
export const serialOfValueText = (text: string, reading: DateReading): number | null => dateTimeValueOf(text, reading) ?? valueDateOf(text, reading);

/** How dates are read now: day-first or not, and the year a date written without one falls in. */
export const readingNow = (preferDDMMYYYY = false, now: Date = new Date()): DateReading => ({ preferDDMMYYYY, currentYear: now.getFullYear() });
