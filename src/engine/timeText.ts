/**
 * Text that holds a date, a time of day, or both: what DATEVALUE and TIMEVALUE read. A time is
 * `h:mm`, `h:mm:ss` (seconds may have a fraction) or `h AM`, with AM / PM in any case; an hour runs
 * 0–23 without AM / PM and 1–12 with it, minutes and seconds 0–59. The date part is read as a
 * cell's text is (`dateSerialFromText`).
 */

import { dateSerialFromText } from "./dateText";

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

/** DATEVALUE: the serial of the date `text` holds, a time after it left out; null when none. */
export function dateValueOf(text: string, preferDDMMYYYY = false): number | null {
  const trimmed = text.trim();
  const dateText = splitTime(trimmed)?.before ?? trimmed;
  if (dateText === "") return null;
  const serial = dateSerialFromText(dateText, preferDDMMYYYY);
  return serial === null ? null : Math.floor(serial);
}

/** TIMEVALUE: the fraction of a day of the time `text` holds, a date before it left out; null
 *  when it holds no time, or what stands before the time is no date. */
export function timeValueOf(text: string, preferDDMMYYYY = false): number | null {
  const time = splitTime(text.trim());
  if (time === null) return null;
  return time.before === "" || dateSerialFromText(time.before, preferDDMMYYYY) !== null ? time.fraction : null;
}
