/**
 * Day counts for DAYS360 and YEARFRAC, on serials. 30/360 counts every month as 30 days; the US
 * (NASD) and European methods differ in how they move the 31st and the end of February. YEARFRAC's
 * actual/actual basis divides by the length of the year the span lies in, or the average length of
 * the years it touches. The rules follow Microsoft's pages, and for YEARFRAC's bases 0 and 1 the
 * algorithm Excel is known to use (D. A. Wheeler, "YEARFRAC incompatibilities", 2008).
 */

import { civilFromSerial, dayCountCivil, daySerialToTheSecond, daysFromCivil, daysInMonth, excelDaysInMonth } from "./serialCalendar";
import { LAST_SERIAL } from "./date-calendar";
import { NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

const DAYS_PER_MONTH_30 = 30;
const DAYS_PER_YEAR_360 = 360;
const DAYS_PER_YEAR_365 = 365;
const DAYS_PER_LEAP_YEAR = 366;
const LAST_DAY_31 = 31;
const FEBRUARY = 2;
const LEAP_DAY = 29;

/** Whether a serial is one of Excel's dates, 1900 through 9999-12-31 (its time aside). */
export const isExcelDate = (serial: number): boolean => Number.isFinite(serial) && serial >= 0 && Math.floor(serial) <= LAST_SERIAL;

export interface Day {
  year: number;
  month: number;
  day: number;
}

/** The calendar day of a serial, as Excel's day counts read it: 60 is 1900-02-29 and 0 is 1899-12-31. */
export const dayOf = (serial: number): Day => dayCountCivil(Math.floor(serial));
/** The calendar day of a serial as YEARFRAC reads it, as YEAR labels it: 0 is 1900-01-00. */
const labelledDayOf = (serial: number): Day => civilFromSerial(Math.floor(serial));
/** The calendar day of a serial as DAYS360 reads it: to the second, labelled as YEAR labels it. */
const days360DayOf = (serial: number): Day => civilFromSerial(daySerialToTheSecond(serial));

export const isLastOfMonth = ({ year, month, day }: Day): boolean => day === daysInMonth(year, month);
export const isLastOfFebruary = (date: Day): boolean => date.month === FEBRUARY && isLastOfMonth(date);
export const isLeapYear = (year: number): boolean => daysInMonth(year, FEBRUARY) === LEAP_DAY;

/** Days from `start` to `end` with every month 30 days long, the days already moved by a method. */
export const thirtyDayCount = (start: Day, startDay: number, end: Day, endDay: number): number =>
  (end.year - start.year) * DAYS_PER_YEAR_360 + (end.month - start.month) * DAYS_PER_MONTH_30 + (endDay - startDay);

/** DAYS360, each date read to the second. US (method FALSE): a start on a month's last day is the 30th; an end on the 31st is
 *  the 30th when the start is the 30th, else it stays, which counts as the next month's 1st.
 *  European (method TRUE): a 31st is the 30th at either end. */
export function days360(start: number, end: number, european: boolean): number {
  const [from, to] = [days360DayOf(start), days360DayOf(end)];
  if (european) return thirtyDayCount(from, Math.min(from.day, DAYS_PER_MONTH_30), to, Math.min(to.day, DAYS_PER_MONTH_30));
  const startDay = from.day === excelDaysInMonth(from.year, from.month) ? DAYS_PER_MONTH_30 : from.day;
  const endDay = to.day === LAST_DAY_31 && startDay >= DAYS_PER_MONTH_30 ? DAYS_PER_MONTH_30 : to.day;
  return thirtyDayCount(from, startDay, to, endDay);
}

/** The days YEARFRAC basis 0 counts with, by Excel's rules taken in order: the first that applies
 *  decides. The end's 31st looks at the start as written, before a February end moves it. */
function usBasisDays(from: Day, to: Day): [number, number] {
  if (from.day === LAST_DAY_31) return [DAYS_PER_MONTH_30, to.day === LAST_DAY_31 ? DAYS_PER_MONTH_30 : to.day];
  if (from.day === DAYS_PER_MONTH_30 && to.day === LAST_DAY_31) return [from.day, DAYS_PER_MONTH_30];
  if (isLastOfFebruary(from) && isLastOfFebruary(to)) return [DAYS_PER_MONTH_30, DAYS_PER_MONTH_30];
  if (isLastOfFebruary(from)) return [DAYS_PER_MONTH_30, to.day];
  return [from.day, to.day];
}

/** YEARFRAC basis 0, US 30/360, with its own end-of-February rules. */
function usThirty360(from: Day, to: Day): number {
  const [startDay, endDay] = usBasisDays(from, to);
  return thirtyDayCount(from, startDay, to, endDay) / DAYS_PER_YEAR_360;
}

/** Whether `to` is no more than a year after `from`. */
export const withinAYear = (from: Day, to: Day): boolean =>
  from.year === to.year || (to.year === from.year + 1 && (from.month > to.month || (from.month === to.month && from.day >= to.day)));

const daysInYear = (year: number): number => (isLeapYear(year) ? DAYS_PER_LEAP_YEAR : DAYS_PER_YEAR_365);

const timeOf = ({ year, month, day }: Day): number => daysFromCivil(year, month, day);

/** Whether a 29 February lies in the span, both ends included. */
function holdsLeapDay(from: Day, to: Day): boolean {
  const years = Array.from({ length: to.year - from.year + 1 }, (_, index) => from.year + index);
  const leapDayInSpan = (year: number): boolean => {
    const leapDay = timeOf({ year, month: FEBRUARY, day: LEAP_DAY });
    return leapDay >= timeOf(from) && leapDay <= timeOf(to);
  };
  return years.some((year) => isLeapYear(year) && leapDayInSpan(year));
}

/** The year length YEARFRAC basis 1 divides by. */
function actualYearLength(from: Day, to: Day): number {
  if (withinAYear(from, to)) {
    if (from.year === to.year) return daysInYear(from.year);
    return holdsLeapDay(from, to) ? DAYS_PER_LEAP_YEAR : DAYS_PER_YEAR_365;
  }
  const years = Array.from({ length: to.year - from.year + 1 }, (_, index) => daysInYear(from.year + index));
  return years.reduce((sum, length) => sum + length, 0) / years.length;
}

const BASES: readonly ((from: Day, to: Day, days: number) => number)[] = [
  (from, to) => usThirty360(from, to),
  (from, to, days) => days / actualYearLength(from, to),
  (_from, _to, days) => days / DAYS_PER_YEAR_360,
  (_from, _to, days) => days / DAYS_PER_YEAR_365,
  (from, to) => thirtyDayCount(from, Math.min(from.day, DAYS_PER_MONTH_30), to, Math.min(to.day, DAYS_PER_MONTH_30)) / DAYS_PER_YEAR_360,
];

/** YEARFRAC: the span between two dates in years, by `basis` 0–4 (truncated); the order of the
 *  dates does not matter. Another basis, or a date outside Excel's dates, is #NUM!. */
export function yearFraction(first: number, second: number, basis: number): number | SpreadsheetError {
  const rule = BASES[Math.trunc(basis)];
  if (rule === undefined || !isExcelDate(first) || !isExcelDate(second)) return NUM_ERROR;
  const [start, end] = first <= second ? [Math.floor(first), Math.floor(second)] : [Math.floor(second), Math.floor(first)];
  return start === end ? 0 : rule(labelledDayOf(start), labelledDayOf(end), end - start);
}
