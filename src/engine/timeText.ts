/**
 * Text that holds a date, a time of day, or both: what DATEVALUE, TIMEVALUE and VALUE read. A time
 * is a clock time (`clockAtEnd`: `h:mm`, `h:mm:ss.f`, `h AM`, one field perhaps past its range) or
 * `8時30分` (`japaneseTimeFraction`). A date is read as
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
import { clockAtEnd } from "./clockText";
import { monthNameDateSerial } from "./monthNameDate";
import { refusesSlashDate } from "./slashDateRefusal";
import { monthFirstDateReading, numericDateReading, type NumericDateReading } from "./numericDateText";

const MS_PER_DAY = 86_400_000;

/** The time at the end of `text` as a serial (a day and more past 24 hours) and the text before
 *  it, or null when it ends in no time. A Japanese time stands alone. */
function splitTime(text: string): { serial: number; before: string } | null {
  const japanese = japaneseTimeFraction(text);
  if (japanese !== null) return { serial: japanese, before: "" };
  const clock = clockAtEnd(text);
  return clock === null ? null : { serial: clock.milliseconds / MS_PER_DAY, before: clock.before };
}

const MONTHS_PER_YEAR = 12;

/** The order a workbook writes dates in: day first, month first as en-US Excel reads it, or
 *  neither, which is the engine's own reading (year first for three short numbers, as ja-JP). */
interface DateOrderFlags {
  readonly preferDDMMYYYY?: boolean | undefined;
  readonly monthFirstDates?: boolean | undefined;
}

/** A date order: the flags, or day first or not alone. */
export type DateOrder = boolean | DateOrderFlags;

export interface DateReading {
  preferDDMMYYYY: boolean;
  /** Read numeric-month dates as en-US Excel does, not as the engine's own reading. */
  monthFirstDates?: boolean;
  /** The year a date written without one stands in. */
  currentYear: number;
}

function monthOfName(name: string): number | null {
  const lower = name.toLowerCase();
  const index = [MONTH_NAMES_SHORT, MONTH_NAMES_FULL].map((names) => names.findIndex((month) => month.toLowerCase() === lower)).find((found) => found >= 0);
  return index === undefined ? null : index + 1;
}

const ISO_DATE = /^(\d{4}) *[-/] *(\d{1,2}) *[-/] *(\d{1,2})$/;
const NUMERIC_DATE = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/;
const DAY_NAMED_MONTH = /^(\d{1,2})[-\s]([a-z]{3,9})\.?(?:[-\s,]+(\d{2}|\d{4}))?$/i;
const NAMED_MONTH_DAY = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/i;

/** A date written with its month as a number: year first (ISO, spaces perhaps around the
 *  separators), or month and day in the reading's order. */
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

/** A date with a numeric month as the order reads it ahead of the other readers: as Mac ja-JP Excel
 *  does (`numericDateReading`) in the engine's own reading, as en-US Excel does in a month-first
 *  order (`monthFirstDateReading`); null when day first or the text is not of that form. */
export function monthFirstNumericDate(text: string, { preferDDMMYYYY, monthFirstDates, currentYear }: DateReading): NumericDateReading {
  if (preferDDMMYYYY) return null;
  return monthFirstDates === true ? monthFirstDateReading(text, currentYear) : numericDateReading(text, currentYear);
}

/** The serial of the date `text` is: a numeric-month date, DATEVALUE's forms, a year-less one,
 *  Japanese text, then a cell's; none for a slash date Excel refuses (`refusesSlashDate`). */
function dateOf(text: string, reading: DateReading): number | null {
  const numeric = monthFirstNumericDate(text, reading);
  if (numeric !== null) return numeric.serial;
  if (refusesSlashDate(text, reading.preferDDMMYYYY)) return null;
  const named = yearlessDate(text, reading) ?? monthNameDateSerial(text) ?? namedMonthDate(text, reading);
  return numericDate(text, reading) ?? named ?? japaneseDateSerial(text, reading.currentYear) ?? dateSerialFromText(text, reading.preferDDMMYYYY);
}

// A Japanese date takes no time after it (`2026年1月1日 1:30`, `R8.1.1 1:30` are no value).
const KANJI_DATE_MARK = /[年月日]/;

/** The serial of the date written beside a time, or null when it is none. */
const dateBeforeTime = (text: string, reading: DateReading): number | null =>
  KANJI_DATE_MARK.test(text) || japaneseDateSerial(text, reading.currentYear) !== null ? null : dateOf(text, reading);

const IDEOGRAPHIC_SPACE = "\u3000";

/** `text` as the date and time reader sees it, full-width forms in ASCII and spaces trimmed; null
 *  for text too long, or one opening with an ideographic space, which Excel reads as no value. */
function readableText(text: string): string | null {
  if (!fitsValueTextLength(text) || text.startsWith(IDEOGRAPHIC_SPACE)) return null;
  return halfWidthAscii(text).trim();
}

interface DatedTime {
  date: number;
  time: number;
}

/** The date written before a time (0 when there is none) and the time as a serial; null when
 *  `text` ends in no time, or what stands before it is no date. */
function timeAtEnd(readable: string, reading: DateReading): DatedTime | null {
  const time = splitTime(readable);
  const date = time === null ? null : time.before === "" ? 0 : dateBeforeTime(time.before, reading);
  return time === null || date === null ? null : { date, time: time.serial };
}

const DASHED_MONTH_DAY = /^\d{1,2}-\d{1,2}$/;

/** The serial of the date written after a time: one beside a time, or a month and day joined by
 *  `-` read as one joined by `/` (`1:30-5-5`); null when it is none. */
const dateAfterTime = (text: string, reading: DateReading): number | null =>
  dateBeforeTime(text, reading) ?? (DASHED_MONTH_DAY.test(text) ? dateBeforeTime(text.replace("-", "/"), reading) : null);

/** `readable` split at `index`, after spaces or a `-`: a time alone and the date after it, or a date
 *  and time and a date after them that is read and left out; null when it is neither. */
function splitAtDate(readable: string, index: number, reading: DateReading): DatedTime | null {
  const before = readable.slice(0, index).trimEnd();
  const timed = timeAtEnd(before, reading);
  const date = timed === null ? null : dateAfterTime(readable.slice(index), reading);
  if (timed === null || date === null) return null;
  return splitTime(before)?.before === "" ? { date, time: timed.time } : timed;
}

// A date follows a time after spaces, or right after the `-` that closes the time.
const DATE_SPLITS = / +|-/g;

/** A time followed by a date (`1:30 1/2`, `6 PM 2026/7/7`, `1:30-5-5`), or a date and time with a
 *  date after them left out (`2026/1/1 1:30 1/2`); null when `readable` is neither. */
function timeBeforeDate(readable: string, reading: DateReading): DatedTime | null {
  const splits = [...readable.matchAll(DATE_SPLITS)].map((split) => split.index + split[0].length);
  return splits.map((index) => splitAtDate(readable, index, reading)).find((found) => found !== null) ?? null;
}

/** The date beside a time (0 when there is none) and the time as a serial: a time at the end, or
 *  one before a date; null when `readable` is neither. */
const datedTime = (readable: string, reading: DateReading): DatedTime | null => timeAtEnd(readable, reading) ?? timeBeforeDate(readable, reading);

/** The text as the readers see it, or null when it is empty or no text they read. */
function nonEmptyReadable(text: string): string | null {
  const readable = readableText(text);
  return readable === "" ? null : readable;
}

/** A time written alone (`6 pm`, `18:30`, `25:00`), as a fraction of a day; null when anything
 *  else, such as a date, is written with it. */
export function timeAloneOf(text: string): number | null {
  const readable = nonEmptyReadable(text);
  const split = readable === null ? null : splitTime(readable);
  return split !== null && split.before.trim() === "" ? split.serial : null;
}

/** DATEVALUE: the serial of the date `text` holds, the whole days of a time after it added (a
 *  time alone is 0, `9999:59` 416); null when none. */
export function dateValueOf(text: string, reading: DateReading): number | null {
  const readable = nonEmptyReadable(text);
  if (readable === null) return null;
  const timed = datedTime(readable, reading);
  const serial = timed === null ? (splitTime(readable) === null ? dateOf(readable, reading) : null) : timed.date + timed.time;
  return serial === null ? null : Math.floor(serial);
}

/** TIMEVALUE: the fraction of a day of the time `text` holds, whole days left out (`25:00` is an
 *  hour), a date before it left out; 0 for a date alone; null for anything else. */
export function timeValueOf(text: string, reading: DateReading): number | null {
  const readable = nonEmptyReadable(text);
  if (readable === null) return null;
  const timed = datedTime(readable, reading);
  if (timed !== null) return timed.time - Math.floor(timed.time);
  return splitTime(readable) === null && dateOf(readable, reading) !== null ? 0 : null;
}

/** A date and time written as text, as one serial: a time alone (`12:45`), or after a date
 *  (`7/18/2011 7:45`); null when `text` holds no time, or what stands before it is no date. */
export function dateTimeValueOf(text: string, reading: DateReading): number | null {
  const readable = nonEmptyReadable(text);
  const timed = readable === null ? null : datedTime(readable, reading);
  return timed === null ? null : timed.date + timed.time;
}

const HAS_LETTER = /[a-z]/i;

/** A date with its year as VALUE reads it: a month by name (`monthNameDateSerial`), or by number as
 *  a cell's text is (`parseDate`) but for the slash dates VALUE refuses (`refusesSlashDate`). */
function valueWrittenDate(readable: string, { preferDDMMYYYY }: DateReading): number | null {
  if (HAS_LETTER.test(readable)) return monthNameDateSerial(readable);
  return refusesSlashDate(readable, preferDDMMYYYY) ? null : parseDate(readable, preferDDMMYYYY);
}

/** A date alone as VALUE and arithmetic read it: a numeric-month date, one with its year
 *  (`valueWrittenDate`), year-less, or Japanese; not DATEVALUE's wider forms (`2 Jan, 2026`). */
function valueDateOf(text: string, reading: DateReading): number | null {
  const readable = readableText(text);
  if (readable === null) return null;
  const numeric = monthFirstNumericDate(readable, reading);
  if (numeric !== null) return numeric.serial;
  return valueWrittenDate(readable, reading) ?? yearlessDate(readable, reading) ?? japaneseDateSerial(readable, reading.currentYear);
}

/** A date, a date and time, or a time alone written as text, as VALUE reads it into one serial;
 *  null when it is none. */
export const serialOfValueText = (text: string, reading: DateReading): number | null => dateTimeValueOf(text, reading) ?? valueDateOf(text, reading);

/** The serial of the date a function argument or TEXT's value holds as text: a numeric-month date
 *  in the month-first reading, else a cell's text (`dateSerialFromText`); null when none. */
export function formulaDateSerial(text: string, reading: DateReading): number | null {
  const numeric = monthFirstNumericDate(text.trim(), reading);
  return numeric === null ? dateSerialFromText(text, reading.preferDDMMYYYY) : numeric.serial;
}

/** How dates are read now: in the date order given, and the year a date written without one falls in. */
export function readingNow(order: DateOrder = false, now: Date = new Date()): DateReading {
  const flags = typeof order === "boolean" ? { preferDDMMYYYY: order } : order;
  const monthFirst = flags.monthFirstDates === true ? { monthFirstDates: true } : {};
  return { preferDDMMYYYY: flags.preferDDMMYYYY === true, ...monthFirst, currentYear: now.getFullYear() };
}
