/**
 * Date rules shared by the holiday calendars (holidays-jp-math.ts, holidays-us-math.ts,
 * holidays-gb-math.ts): weekdays of a month, Easter, the observed-date shifts, and one year's holiday
 * list, built in the order the holidays package (0.110) adds its holidays (an observed day can depend on
 * what is already on a date). Dates are Excel serials of the years 1980–2050, where serials count real days.
 */

import { civilFromSerial, serialFromCivil, weekdayOfSerial } from "../serialCalendar";

export const SUNDAY = 0;
export const MONDAY = 1;
export const THURSDAY = 4;
export const SATURDAY = 6;
const DAYS_PER_WEEK = 7;

/** A holiday of a calendar: its date and its name (two on one date joined by "; ", as the package joins them). */
export interface HolidayRow {
  serial: number;
  name: string;
}

export const dateOf = (year: number, month: number, day: number): number => serialFromCivil(year, month, day);

/** The `nth` (1 = first) `weekday` (0 = Sunday) of a month. */
export function nthWeekdayOf(year: number, month: number, weekday: number, nth: number): number {
  const first = dateOf(year, month, 1);
  return first + ((weekday - weekdayOfSerial(first) + DAYS_PER_WEEK) % DAYS_PER_WEEK) + (nth - 1) * DAYS_PER_WEEK;
}

/** The last `weekday` (0 = Sunday) of a month. */
export function lastWeekdayOf(year: number, month: number, weekday: number): number {
  const last = dateOf(year, month + 1, 1) - 1;
  return last - ((weekdayOfSerial(last) - weekday + DAYS_PER_WEEK) % DAYS_PER_WEEK);
}

/** Easter Sunday of the Gregorian calendar (the anonymous Gregorian computus). */
export function easterSunday(year: number): number {
  const golden = year % 19;
  const century = Math.floor(year / 100);
  const yearOfCentury = year % 100;
  const epact = (19 * golden + century - Math.floor(century / 4) - Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3) + 15) % 30;
  const weekdayShift = (32 + 2 * (century % 4) + 2 * Math.floor(yearOfCentury / 4) - epact - (yearOfCentury % 4)) % 7;
  const correction = Math.floor((golden + 11 * epact + 22 * weekdayShift) / 451);
  const monthDay = epact + weekdayShift - 7 * correction + 114;
  return dateOf(year, Math.floor(monthDay / 31), (monthDay % 31) + 1);
}

/** Days a holiday moves by when it falls on a weekday (0 = Sunday); a weekday left out keeps it. */
export type ShiftRule = Readonly<Partial<Record<number, number>>>;

export const isWeekend = (serial: number): boolean => weekdayOfSerial(serial) === SATURDAY || weekdayOfSerial(serial) === SUNDAY;

/** The date a holiday is observed on under `rule`: the date itself when the rule keeps it. */
const shiftedBy = (serial: number, rule: ShiftRule): number => serial + (rule[weekdayOfSerial(serial)] ?? 0);

/** One year's holidays being built: the names on each date, in the order they were added. */
export interface HolidayYear {
  readonly year: number;
  readonly names: Map<number, string[]>;
}

export const holidayYear = (year: number): HolidayYear => ({ year, names: new Map() });

/** Adds `name` on `serial` when the date is in the list's year (the package keeps only those); answers the date. */
export function addHoliday(list: HolidayYear, serial: number, name: string): number {
  if (civilFromSerial(serial).year !== list.year) return serial;
  const names = list.names.get(serial) ?? [];
  if (!names.includes(name)) list.names.set(serial, [...names, name]);
  return serial;
}

/** Adds the holiday on `serial` again on the date `rule` moves it to, named by `label`, when it moves. */
export function addObserved(list: HolidayYear, serial: number, rule: ShiftRule, label: string): void {
  const observed = shiftedBy(serial, rule);
  if (observed !== serial) addHoliday(list, observed, label);
}

export const isHoliday = (list: HolidayYear, serial: number): boolean => list.names.has(serial);

/** The year's holidays by date, each date's names sorted and joined by "; ", as the package joins them. */
export const holidayRows = (list: HolidayYear): HolidayRow[] =>
  [...list.names.entries()].toSorted(([left], [right]) => left - right).map(([serial, names]) => ({ serial, name: names.toSorted().join("; ") }));
