/**
 * A time zone's offset from UTC at an instant, from the runtime's time-zone database through
 * `Intl.DateTimeFormat` (IANA names such as "America/New_York", "UTC", or a fixed "+09:00"). No
 * network and no host zone: the answer depends only on the zone named and the database's version.
 */

import type { OffsetAt } from "./zoneConversion";

const PART_FIELDS: readonly Intl.DateTimeFormatPartTypes[] = ["year", "month", "day", "hour", "minute", "second"];
const MILLISECONDS_PER_SECOND = 1000;
const NUMERIC = "numeric";

/** The formatter for a zone, or null for a name the database does not have. */
function formatterOf(zone: string): Intl.DateTimeFormat | null {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: NUMERIC,
      month: NUMERIC,
      day: NUMERIC,
      hour: NUMERIC,
      minute: NUMERIC,
      second: NUMERIC,
    });
  } catch {
    // RangeError: the database has no zone of that name.
    return null;
  }
}

/** The wall time the formatter shows at a UTC instant, as epoch milliseconds read as UTC. */
function wallMilliseconds(formatter: Intl.DateTimeFormat, utcMilliseconds: number): number {
  const parts = new Map(formatter.formatToParts(new Date(utcMilliseconds)).map((part) => [part.type, Number(part.value)]));
  const [year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0] = PART_FIELDS.map((field) => parts.get(field));
  const wall = new Date(0);
  wall.setUTCFullYear(year, month - 1, day);
  wall.setUTCHours(hour, minute, second, utcMilliseconds - Math.floor(utcMilliseconds / MILLISECONDS_PER_SECOND) * MILLISECONDS_PER_SECOND);
  return wall.getTime();
}

/** The offset a named zone has at each instant, or null for a name the database does not have. */
export function zoneOffsetAt(zone: string): OffsetAt | null {
  const formatter = zone.trim() === "" ? null : formatterOf(zone.trim());
  return formatter === null ? null : (utcMilliseconds) => wallMilliseconds(formatter, utcMilliseconds) - utcMilliseconds;
}
