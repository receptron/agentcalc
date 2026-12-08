/**
 * ISDATE, ISEMAIL and ISURL, from Google Sheets: the rules over text already read. Pure.
 *
 * A number is a date when it shows as one: a date format with a day, not a time alone. A date as
 * text is text the engine's typed-cell reader takes for a day (parseDate), plus the forms
 * Google documents beyond it: a year first with the day before the month (`1969-20-07`), a month
 * name with a day and no year (`July 20`, a day the month has in `currentYear`), and any of these
 * followed by a time. A month name with a number that is no day is not a date (`Feb 30`).
 *
 * An email address is a dot-separated local part of the characters RFC 5322 allows unquoted, `@`,
 * and a domain of two or more labels whose last is letters. A URL is such a domain, or with a
 * scheme an IPv4 address, with an optional scheme Google lists, port, path, query and fragment;
 * `mailto:` takes an email address, `news:` and `aim:` anything without a space. Google's list of
 * top-level domains is unpublished, so any of 2 to 63 letters (a DNS label's limit) is taken.
 */

import { parseDate, parseMonthName } from "../date-parser";
import type { DateToken } from "../dateToken";
import { withSystemDateTime } from "../systemDateTimeTag";
import { isRenderableSerial, parseDateFormat } from "../textDateFormat";
import { timeAloneOf, type DateReading } from "../timeText";
import { serialOfWrittenDay } from "../writtenDateParts";

const YEAR_DAY_MONTH = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const MONTH_THEN_DAY = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})$/;
const DAY_THEN_MONTH = /^(\d{1,2})\s+([A-Za-z]{3,9})$/;
const GAP = /\s+/g;

/** `1969-20-07`: Google's year, day, month. */
function isYearDayMonth(text: string): boolean {
  const [, year = "", day = "", month = ""] = YEAR_DAY_MONTH.exec(text) ?? [];
  return year !== "" && serialOfWrittenDay(Number(year), Number(month), Number(day)) !== null;
}

/** `July 20` or `20 July`: a day the named month has in `currentYear`. */
function isYearlessNamedDay(text: string, currentYear: number): boolean {
  const [, name = "", day = ""] = MONTH_THEN_DAY.exec(text) ?? [];
  const [, dayFirst = "", nameAfter = ""] = DAY_THEN_MONTH.exec(text) ?? [];
  const month = parseMonthName(name || nameAfter);
  return month !== null && serialOfWrittenDay(currentYear, month, Number(day || dayFirst)) !== null;
}

const isDayText = (text: string, reading: DateReading): boolean =>
  parseDate(text, reading.preferDDMMYYYY) !== null || isYearDayMonth(text) || isYearlessNamedDay(text, reading.currentYear);

/** A time of day the engine reads (`6:30`, `6 pm`) with no day of its own. */
const isTimeAlone = (text: string): boolean => timeAloneOf(text) !== null;

/** A day followed by a time of day, split at any gap. */
function isDayAndTime(text: string, reading: DateReading): boolean {
  return [...text.matchAll(GAP)].some(({ index, 0: gap }) => isDayText(text.slice(0, index), reading) && isTimeAlone(text.slice(index + gap.length)));
}

/** Whether text is a date as Google's ISDATE reads it (see the file comment). */
export function isDateText(text: string, reading: DateReading): boolean {
  const trimmed = text.trim();
  return isDayText(trimmed, reading) || isDayAndTime(trimmed, reading);
}

const TIME_OF_DAY_KINDS: ReadonlySet<DateToken["kind"]> = new Set(["hour", "minute", "second", "elapsed", "meridiem", "fraction", "literal"]);

/** Whether a number shown in `format` shows a day: a date code with a part beyond the time of day,
 *  on a date Excel has (otherwise it shows as `#####`). */
export function formatShowsDay(format: string, value: number): boolean {
  const date = parseDateFormat(withSystemDateTime(format), value);
  return date !== null && isRenderableSerial(date.serial, date.tokens) && date.tokens.some((token) => !TIME_OF_DAY_KINDS.has(token.kind));
}

const ATOM = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+";
const LABEL = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
const DOMAIN = `(?:${LABEL}\\.)+[A-Za-z]{2,63}`;
const EMAIL = new RegExp(`^${ATOM}(?:\\.${ATOM})*@${DOMAIN}$`);
const LONGEST_LOCAL_PART = 64;
const LONGEST_ADDRESS = 254;

/** Whether text is an email address in the common format (see the file comment). */
export function isEmailText(text: string): boolean {
  const at = text.lastIndexOf("@");
  return EMAIL.test(text) && at <= LONGEST_LOCAL_PART && text.length <= LONGEST_ADDRESS;
}

const OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const IPV4 = `${OCTET}(?:\\.${OCTET}){3}`;
const AFTER_HOST = "(?::\\d{1,5})?(?:[/?#]\\S*)?";
const WEB_ADDRESS = new RegExp(`^(?:(?:https?|ftp|gopher|telnet)://(?:${DOMAIN}|${IPV4})|${DOMAIN})${AFTER_HOST}$`, "i");
const MAILTO = /^mailto:(.*)$/i;
const NEWS_OR_AIM = /^(?:news|aim):\S+$/i;

/** Whether text is a URL as Google's ISURL reads it (see the file comment). */
export function isUrlText(text: string): boolean {
  const [, address] = MAILTO.exec(text) ?? [];
  if (address !== undefined) return isEmailText(address);
  return WEB_ADDRESS.test(text) || NEWS_OR_AIM.test(text);
}
