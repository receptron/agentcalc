/**
 * A clock time written at the end of text, as Excel's VALUE, DATEVALUE and TIMEVALUE read it, in
 * milliseconds. `h:mm`, `h:mm:ss` (the seconds may have a fraction), `h:` (an hour), `m:ss.f`
 * (minutes and seconds), `h:mm.F:x` (read as `h:mm:F.F`, x left out) or `h AM`, after a space or
 * nothing; spaces may stand around a colon, and a `-` may follow a time without AM / PM. One field may pass its range (an hour past 23, a minute or second past 59, so
 * `25:00` is a day and an hour); two may not, and none may with AM / PM, where the hour runs 0–12.
 * An hour has up to four digits; a field of three or four digits must be at least 100. A fraction
 * of a second rounds half up to the millisecond. Pure.
 */

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const HOURS_PER_HALF_DAY = 12;
const LAST_HOUR = 23;
const LAST_MINUTE = 59;
const LAST_SECOND = 59;
const SHORT_FIELD_DIGITS = 2;
const LEAST_LONG_FIELD = 100;
// Milliseconds and the digit after them, which decides the rounding.
const FRACTION_DIGITS = 4;
const ROUNDING_STEP = 10;

// a space before (a tab is no separator), first field, `:` second field (perhaps empty), `:` third field, `.fraction`, AM / PM, a trailing `-`.
const CLOCK_AT_END = /(?:^| )(\d{1,4})(?:\s*:\s*(\d{0,2})(?:\s*:\s*(\d{1,2}))?(?:\.(\d+))?)?(?:\s+([ap])m?(?:\s*\.)?|(\s*-))?$/i;
// a space before, hour, `:` minutes, `.` seconds that are their own fraction too, `:` a field left out, AM / PM, a trailing `-`.
const ODD_FRACTION_AT_END = /(?:^| )(\d{1,4})\s*:\s*(\d{1,2})\.(\d{1,2})\s*:\s*(\d{1,4})(?:\s+([ap])m?(?:\s*\.)?|(\s*-))?$/i;

interface ClockFields {
  hour: string;
  minute: string;
  second: string;
  fraction: string;
  meridiem: string;
}

/** Milliseconds of a fraction of a second, rounded half up. */
function fractionMilliseconds(digits: string): number {
  return Math.round(Number(digits.padEnd(FRACTION_DIGITS, "0").slice(0, FRACTION_DIGITS)) / ROUNDING_STEP);
}

/** Whether a field's digits are allowed: a long field must be at least 100 (`001` is not). */
const fieldWritten = (digits: string): boolean => digits.length <= SHORT_FIELD_DIGITS || Number(digits) >= LEAST_LONG_FIELD;

/** The hour on a 24-hour clock with AM / PM, or null when it is past 12. */
function markedHour(hour: number, meridiem: string): number | null {
  if (hour > HOURS_PER_HALF_DAY) return null;
  return (hour % HOURS_PER_HALF_DAY) + (meridiem.toLowerCase() === "p" ? HOURS_PER_HALF_DAY : 0);
}

/** How many of the fields pass their range. */
const overflowCount = (hour: number, minute: number, second: number): number =>
  [hour > LAST_HOUR, minute > LAST_MINUTE, second > LAST_SECOND].filter(Boolean).length;

/** The milliseconds the fields stand for, or null when they break a limit. */
function clockMilliseconds({ hour, minute, second, fraction, meridiem }: ClockFields): number | null {
  if (![hour, minute, second].every(fieldWritten)) return null;
  const [hours, minutes, seconds] = [Number(hour), Number(minute), Number(second)];
  const overflows = overflowCount(hours, minutes, seconds);
  const clockHour = meridiem === "" ? hours : markedHour(hours, meridiem);
  if (clockHour === null || overflows > (meridiem === "" ? 1 : 0)) return null;
  return clockHour * MS_PER_HOUR + minutes * MS_PER_MINUTE + seconds * MS_PER_SECOND + fractionMilliseconds(fraction);
}

/** The fields of a match: `m:ss.f` is minutes and seconds; a bare number needs AM / PM, and `h:` none. */
function fieldsOf(match: RegExpExecArray): ClockFields | null {
  const [, first = "", second, third, fraction = "", meridiem = ""] = match;
  if (second === undefined) return meridiem === "" ? null : { hour: first, minute: "0", second: "0", fraction: "", meridiem };
  if (second === "") return third === undefined && fraction === "" && meridiem === "" ? { hour: first, minute: "0", second: "0", fraction, meridiem } : null;
  if (third === undefined && fraction !== "") return meridiem === "" ? { hour: "0", minute: first, second, fraction, meridiem } : null;
  return { hour: first, minute: second, second: third ?? "0", fraction, meridiem };
}

/** The fields of `h:mm.F:x`: F is the seconds and their fraction both; x must be a written field. */
function oddFractionFields(match: RegExpExecArray): ClockFields | null {
  const [, hour = "", minute = "", second = "", ignored = "", meridiem = ""] = match;
  return fieldWritten(ignored) ? { hour, minute, second, fraction: second, meridiem } : null;
}

interface ClockTime {
  milliseconds: number;
  before: string;
}

type ClockReader = readonly [RegExp, (match: RegExpExecArray) => ClockFields | null];

// `h:mm.F:x` first: where it is no time, the other forms still read the text as before.
const CLOCK_READERS: readonly ClockReader[] = [
  [ODD_FRACTION_AT_END, oddFractionFields],
  [CLOCK_AT_END, fieldsOf],
];

/** The clock time one reader finds at the end of `text`, or null. */
function readClock(text: string, [pattern, fieldsFrom]: ClockReader): ClockTime | null {
  const match = pattern.exec(text);
  const fields = match === null ? null : fieldsFrom(match);
  const milliseconds = fields === null ? null : clockMilliseconds(fields);
  if (match === null || milliseconds === null) return null;
  return { milliseconds, before: text.slice(0, match.index).trim() };
}

/** The clock time at the end of `text` in milliseconds and the text before it, or null when it ends in none. */
export const clockAtEnd = (text: string): ClockTime | null => CLOCK_READERS.map((reader) => readClock(text, reader)).find((time) => time !== null) ?? null;
