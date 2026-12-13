/**
 * The vocabulary of the United States' holiday rules, as the holidays package (0.110) states them for
 * the country and its states and territories: a holiday is a name (which may change with the year), a
 * date rule, the years it applies to, and how it is observed off a weekend. holidays-us-math.ts and
 * holidays-us-states-math.ts write their tables in it.
 */

import { weekdayOfSerial } from "../serialCalendar";
import {
  addHoliday,
  dateOf,
  easterSunday,
  lastWeekdayOf,
  MONDAY,
  nthWeekdayOf,
  SATURDAY,
  SUNDAY,
  THURSDAY,
  type HolidayYear,
  type ShiftRule,
} from "./holiday-rules-math";

export const FRIDAY = 5;

/** A year's list of a US calendar: the observed rule its holidays use unless they name their own. */
export interface UsHolidayYear extends HolidayYear {
  readonly observedRule: ShiftRule;
}

/** Saturday observed the Friday before, Sunday the Monday after. */
export const FEDERAL_OBSERVED: ShiftRule = { [SATURDAY]: -1, [SUNDAY]: 1 };
export const SUNDAY_TO_MONDAY: ShiftRule = { [SUNDAY]: 1 };

type Named = string | ((year: number) => string);
type DateRule = (year: number) => number;
type YearTest = (year: number) => boolean;

/** How a holiday is observed: under the calendar's rule or its own; `ownName` labels only this holiday,
 *  where otherwise every name already on the date is observed, as the package's _add_observed does. */
interface Observance {
  readonly rule?: ShiftRule;
  readonly ownName?: boolean;
}

export interface UsHoliday {
  readonly name: Named;
  readonly date: DateRule;
  readonly when?: YearTest;
  readonly observed?: Observance;
}

const observedLabel = (name: string): string => `${name} (observed)`;

/** The names a holiday on `serial` is observed under. */
function observedNames(list: UsHolidayYear, serial: number, name: string, observance: Observance): readonly string[] {
  return observance.ownName === true ? [name] : (list.names.get(serial) ?? []);
}

function observe(list: UsHolidayYear, serial: number, name: string, observance: Observance): void {
  const rule = observance.rule ?? list.observedRule;
  const observed = serial + (rule[weekdayOfSerial(serial)] ?? 0);
  if (observed === serial) return;
  observedNames(list, serial, name, observance).forEach((each) => addHoliday(list, observed, observedLabel(each)));
}

/** Adds `holiday` to the list when it applies in the list's year. */
export function addUsHoliday(list: UsHolidayYear, holiday: UsHoliday): void {
  if (holiday.when !== undefined && !holiday.when(list.year)) return;
  const name = typeof holiday.name === "string" ? holiday.name : holiday.name(list.year);
  const serial = addHoliday(list, holiday.date(list.year), name);
  if (holiday.observed !== undefined && list.names.has(serial)) observe(list, serial, name, holiday.observed);
}

export const day = (name: Named, date: DateRule, when?: YearTest): UsHoliday => ({ name, date, when });

/** A holiday observed under the calendar's rule (or `rule`) off a weekend. */
export const observedDay = (name: Named, date: DateRule, when?: YearTest, rule?: ShiftRule): UsHoliday => ({
  name,
  date,
  when,
  observed: { rule },
});

// Date rules.
export const on =
  (month: number, dayOfMonth: number): DateRule =>
  (year) =>
    dateOf(year, month, dayOfMonth);
export const nth =
  (month: number, weekday: number, count: number): DateRule =>
  (year) =>
    nthWeekdayOf(year, month, weekday, count);
export const last =
  (month: number, weekday: number): DateRule =>
  (year) =>
    lastWeekdayOf(year, month, weekday);
export const fromEaster =
  (days: number): DateRule =>
  (year) =>
    easterSunday(year) + days;
export const daysAfter =
  (date: DateRule, days: number): DateRule =>
  (year) =>
    date(year) + days;
export const THIRD_MONDAY_OF_JANUARY = nth(1, MONDAY, 3);
export const THIRD_MONDAY_OF_FEBRUARY = nth(2, MONDAY, 3);
export const SECOND_MONDAY_OF_OCTOBER = nth(10, MONDAY, 2);
export const DAY_AFTER_THANKSGIVING = daysAfter(nth(11, THURSDAY, 4), 1);
/** The Tuesday after the first Monday of November. */
export const ELECTION_DAY = daysAfter(nth(11, MONDAY, 1), 1);
export const GOOD_FRIDAY = fromEaster(-2);

// Year tests.
export const since =
  (first: number): YearTest =>
  (year) =>
    year >= first;
export const until =
  (lastYear: number): YearTest =>
  (year) =>
    year <= lastYear;
export const between =
  (first: number, lastYear: number): YearTest =>
  (year) =>
    year >= first && year <= lastYear;
/** Even years from `first`, and every year from `everyYearFrom` when given. */
export const evenYearsSince =
  (first: number, everyYearFrom = Number.POSITIVE_INFINITY): YearTest =>
  (year) =>
    year >= everyYearFrom || (year >= first && year % 2 === 0);
/** Every fourth year from 1789, the years a president is inaugurated. */
export const INAUGURATION_YEAR: YearTest = (year) => year % 4 === 1;

/** `name` from `first` on, `before` until then. */
export const renamed =
  (first: number, name: string, before: Named): Named =>
  (year) =>
    year >= first ? name : typeof before === "string" ? before : before(year);
/** One date rule from `first` on, another until then. */
export const movedFrom =
  (first: number, date: DateRule, before: DateRule): DateRule =>
  (year) =>
    year >= first ? date(year) : before(year);
