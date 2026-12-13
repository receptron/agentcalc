/**
 * The holiday calendars HOLIDAYS reads, by code: Japan, the United States (federal) and each of its
 * states and territories, the United Kingdom and its four subdivisions. Each year is computed by its
 * country's rules, for the calendar's supported years only (1980–2050; California to 2035, where its
 * Diwali table ends); a span reaching outside them has no answer, so it is refused rather than left short.
 */

import { GB_SUBDIVISIONS, unitedKingdomHolidays } from "./holidays-gb-math";
import { japanHolidays } from "./holidays-jp-math";
import { unitedStatesHolidays, US_SUBDIVISIONS } from "./holidays-us-math";
import { LAST_DIWALI_YEAR } from "./holidays-us-states-math";
import type { HolidayRow } from "./holiday-rules-math";

export const FIRST_HOLIDAY_YEAR = 1980;
export const LAST_HOLIDAY_YEAR = 2050;

/** One calendar: its holidays in a year, by date, and the last year it can answer. */
export interface HolidayCalendar {
  readonly holidaysIn: (year: number) => HolidayRow[];
  readonly lastYear: number;
}

const calendar = (holidaysIn: (year: number) => HolidayRow[], lastYear = LAST_HOLIDAY_YEAR): HolidayCalendar => ({ holidaysIn, lastYear });
const usCalendar = (subdivision: string): HolidayCalendar =>
  calendar((year) => unitedStatesHolidays(year, subdivision), subdivision === "CA" ? LAST_DIWALI_YEAR : LAST_HOLIDAY_YEAR);

const CALENDARS: ReadonlyMap<string, HolidayCalendar> = new Map<string, HolidayCalendar>([
  ["JP", calendar(japanHolidays)],
  ["US", calendar((year) => unitedStatesHolidays(year, null))],
  ...US_SUBDIVISIONS.map((subdivision): [string, HolidayCalendar] => [`US-${subdivision}`, usCalendar(subdivision)]),
  ["GB", calendar((year) => unitedKingdomHolidays(year, null))],
  ...GB_SUBDIVISIONS.map((subdivision): [string, HolidayCalendar] => [`GB-${subdivision}`, calendar((year) => unitedKingdomHolidays(year, subdivision))]),
]);

/** The codes HOLIDAYS accepts, as written in its table. */
export const HOLIDAY_CALENDAR_CODES: readonly string[] = [...CALENDARS.keys()];

/** The calendar a code names, read without regard to case or surrounding spaces; null for an unknown code. */
export const holidayCalendarOf = (code: string): HolidayCalendar | null => CALENDARS.get(code.trim().toUpperCase()) ?? null;

const isSupportedYear = (calendarOfYear: HolidayCalendar, year: number): boolean =>
  Number.isInteger(year) && year >= FIRST_HOLIDAY_YEAR && year <= calendarOfYear.lastYear;

/** The holidays from `firstYear` to `lastYear`, both included, by date; null when either year is
 *  outside the calendar's supported ones or the span runs backwards. */
export function holidaysBetween(holidayCalendar: HolidayCalendar, firstYear: number, lastYear: number): HolidayRow[] | null {
  if (!isSupportedYear(holidayCalendar, firstYear) || !isSupportedYear(holidayCalendar, lastYear) || lastYear < firstYear) return null;
  return Array.from({ length: lastYear - firstYear + 1 }, (_, offset) => holidayCalendar.holidaysIn(firstYear + offset)).flat();
}
