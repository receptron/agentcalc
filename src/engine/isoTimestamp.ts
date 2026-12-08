/**
 * An ISO 8601 timestamp, as APIs and logs write one, as a date serial in UTC:
 * `YYYY-MM-DD`, then optionally `T` (or a space) and `HH:MM`, `:SS` and a fraction of a second,
 * then, after a time, optionally `Z` or an offset `±HH:MM` (`±HHMM`, `±HH`). With no offset the time is read as
 * written. The day must exist from 1900 through 9999 and the time be 00:00 to 23:59:59.999…; an
 * offset is at most 23:59. Pure.
 */

import { serialOfWrittenDay } from "./writtenDateParts";

const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}(?:[.,]\d+)?))?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i;
const OFFSET = /^([+-])(\d{2}):?(\d{2})?$/;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const SECONDS_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR * SECONDS_PER_MINUTE;

/** Minutes east of UTC an offset designator names, or null for one past 23:59. */
function offsetMinutes(designator: string): number | null {
  const [, sign = "+", hours = "0", minutes = "0"] = OFFSET.exec(designator) ?? [];
  if (Number(hours) >= HOURS_PER_DAY || Number(minutes) >= MINUTES_PER_HOUR) return null;
  return (sign === "-" ? -1 : 1) * (Number(hours) * MINUTES_PER_HOUR + Number(minutes));
}

/** Seconds into the day, or null for a time past 23:59:59.999…. */
function secondsOfDay(hours: string, minutes: string, seconds: string): number | null {
  const [h, m, s] = [Number(hours), Number(minutes), Number(seconds.replace(",", "."))];
  if (h >= HOURS_PER_DAY || m >= MINUTES_PER_HOUR || s >= SECONDS_PER_MINUTE) return null;
  return (h * MINUTES_PER_HOUR + m) * SECONDS_PER_MINUTE + s;
}

/** The UTC serial an ISO 8601 timestamp stands for, or null for text that is not one. */
export function isoTimestampSerial(text: string): number | null {
  const [, year, month, day, hours = "0", minutes = "0", seconds = "0", designator = "Z"] = TIMESTAMP.exec(text.trim()) ?? [];
  if (year === undefined) return null;
  const daySerial = serialOfWrittenDay(Number(year), Number(month), Number(day));
  const time = secondsOfDay(hours, minutes, seconds);
  const offset = designator.toUpperCase() === "Z" ? 0 : offsetMinutes(designator);
  if (daySerial === null || time === null || offset === null) return null;
  return daySerial + (time - offset * SECONDS_PER_MINUTE) / SECONDS_PER_DAY;
}
