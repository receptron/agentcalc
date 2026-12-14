/**
 * Pure parser for DATE.RANGE. Maps the supported pandas.date_range aliases and positive
 * multiples to a step or calendar anchor, returning null for an unsupported frequency.
 */

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
export const SECONDS_PER_DAY = 86400;
const MONTHS_PER_QUARTER = 3;
const MONTHS_PER_YEAR = 12;

const TICK_SECONDS = new Map([
  ["D", SECONDS_PER_DAY],
  ["h", SECONDS_PER_HOUR],
  ["min", SECONDS_PER_MINUTE],
  ["s", 1],
]);

export interface MonthFrequency {
  kind: "month";
  months: number;
  last: boolean;
  business: boolean;
  multiple: number;
}
export type Frequency =
  { kind: "tick"; seconds: number } | { kind: "week"; weekday: number; multiple: number } | { kind: "business"; multiple: number } | MonthFrequency;

function monthFrequency(alias: string, multiple: number): MonthFrequency | null {
  if (!/^(?:B?M|Q|Y)[SE]$/.test(alias)) return null;
  const months = alias.startsWith("Q") ? MONTHS_PER_QUARTER : alias.startsWith("Y") ? MONTHS_PER_YEAR : 1;
  return { kind: "month", months, last: alias.endsWith("E"), business: alias.startsWith("B"), multiple };
}

/** Reads the supported pandas offsets without folding case or trimming spaces. */
export function dateRangeFrequency(text: string): Frequency | null {
  const match = /^(\d*)([A-Za-z-]+)$/.exec(text);
  const alias = match?.[2];
  // Larger strides are indistinguishable within the calendar and can overflow to Infinity.
  const multiple = Math.min(Number(match?.[1] || 1), Number.MAX_SAFE_INTEGER);
  if (!alias || multiple === 0) return null;
  if (alias === "B") return { kind: "business", multiple };
  if (alias === "W" || alias.startsWith("W-")) {
    const weekday = WEEKDAYS.indexOf(alias === "W" ? "SUN" : alias.slice(2));
    return weekday < 0 ? null : { kind: "week", weekday, multiple };
  }
  const unit = TICK_SECONDS.get(alias);
  return unit === undefined ? monthFrequency(alias, multiple) : { kind: "tick", seconds: unit * multiple };
}
