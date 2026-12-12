/**
 * The holiday calendars HOLIDAYS reads, by code: Japan, the United States' federal holidays, the United
 * Kingdom and its four subdivisions. Each year is computed by its country's rules, for the years
 * 1980–2050 only; a span reaching outside them has no answer, so it is refused rather than left short.
 */

import { GB_SUBDIVISIONS, unitedKingdomHolidays } from "./holidays-gb-math";
import { japanHolidays } from "./holidays-jp-math";
import { unitedStatesHolidays } from "./holidays-us-math";
import type { HolidayRow } from "./holiday-rules-math";

export const FIRST_HOLIDAY_YEAR = 1980;
export const LAST_HOLIDAY_YEAR = 2050;

/** One calendar's holidays in a year, by date. */
export type HolidayCalendar = (year: number) => HolidayRow[];

const CALENDARS: ReadonlyMap<string, HolidayCalendar> = new Map<string, HolidayCalendar>([
  ["JP", japanHolidays],
  ["US", unitedStatesHolidays],
  ["GB", (year) => unitedKingdomHolidays(year, null)],
  ...GB_SUBDIVISIONS.map((subdivision): [string, HolidayCalendar] => [`GB-${subdivision}`, (year) => unitedKingdomHolidays(year, subdivision)]),
]);

/** The codes HOLIDAYS accepts, as written in its table. */
export const HOLIDAY_CALENDAR_CODES: readonly string[] = [...CALENDARS.keys()];

/** The calendar a code names, read without regard to case or surrounding spaces; null for an unknown code. */
export const holidayCalendarOf = (code: string): HolidayCalendar | null => CALENDARS.get(code.trim().toUpperCase()) ?? null;

const isSupportedHolidayYear = (year: number): boolean => Number.isInteger(year) && year >= FIRST_HOLIDAY_YEAR && year <= LAST_HOLIDAY_YEAR;

/** The holidays from `firstYear` to `lastYear`, both included, by date; null when either year is
 *  outside the supported ones or the span runs backwards. */
export function holidaysBetween(calendar: HolidayCalendar, firstYear: number, lastYear: number): HolidayRow[] | null {
  if (!isSupportedHolidayYear(firstYear) || !isSupportedHolidayYear(lastYear) || lastYear < firstYear) return null;
  return Array.from({ length: lastYear - firstYear + 1 }, (_, offset) => calendar(firstYear + offset)).flat();
}
