/**
 * The United States' federal holidays for one year of 1980–2050, as the holidays package (0.110) lists
 * the country with no state: a holiday on a Saturday is also observed the Friday before, one on a
 * Sunday the Monday after, and next year's New Year's Day on a Saturday is observed on 31 December.
 */

import {
  addHoliday,
  addObserved,
  dateOf,
  holidayRows,
  holidayYear,
  lastWeekdayOf,
  MONDAY,
  nthWeekdayOf,
  SATURDAY,
  SUNDAY,
  THURSDAY,
  type HolidayRow,
  type HolidayYear,
  type ShiftRule,
} from "./holiday-rules-math";

const OBSERVED: ShiftRule = { [SATURDAY]: -1, [SUNDAY]: 1 };
const observedLabel = (name: string): string => `${name} (observed)`;
const NEW_YEARS_DAY = "New Year's Day";

/** Adds one holiday to a year's list. */
type HolidayRule = (list: HolidayYear) => void;

/** A fixed date from `from` on, also observed off a weekend. */
const fixedDay =
  (name: string, month: number, day: number, from = 0): HolidayRule =>
  (list) => {
    if (list.year < from) return;
    addObserved(list, addHoliday(list, dateOf(list.year, month, day), name), OBSERVED, observedLabel(name));
  };

/** A date by weekday (never on a weekend), from `from` on. */
const weekdayDay =
  (name: string, date: (year: number) => number, from = 0): HolidayRule =>
  (list) => {
    if (list.year >= from) addHoliday(list, date(list.year), name);
  };

/** Next year's New Year's Day, observed in this year when it falls on a Saturday. */
const nextNewYearObserved: HolidayRule = (list) => addObserved(list, dateOf(list.year + 1, 1, 1), OBSERVED, observedLabel(NEW_YEARS_DAY));

/** In the package's order: the holidays every state keeps, then the federal ones. */
const FEDERAL_HOLIDAYS: readonly HolidayRule[] = [
  fixedDay(NEW_YEARS_DAY, 1, 1),
  nextNewYearObserved,
  weekdayDay("Memorial Day", (year) => lastWeekdayOf(year, 5, MONDAY)),
  fixedDay("Juneteenth National Independence Day", 6, 19, 2021),
  fixedDay("Independence Day", 7, 4),
  weekdayDay("Labor Day", (year) => nthWeekdayOf(year, 9, MONDAY, 1)),
  weekdayDay("Thanksgiving Day", (year) => nthWeekdayOf(year, 11, THURSDAY, 4)),
  fixedDay("Christmas Day", 12, 25),
  weekdayDay("Martin Luther King Jr. Day", (year) => nthWeekdayOf(year, 1, MONDAY, 3), 1986),
  weekdayDay("Washington's Birthday", (year) => nthWeekdayOf(year, 2, MONDAY, 3)),
  weekdayDay("Columbus Day", (year) => nthWeekdayOf(year, 10, MONDAY, 2)),
  fixedDay("Veterans Day", 11, 11),
];

/** The United States' federal holidays in `year`, by date. */
export function unitedStatesHolidays(year: number): HolidayRow[] {
  const list = holidayYear(year);
  FEDERAL_HOLIDAYS.forEach((rule) => rule(list));
  return holidayRows(list);
}
