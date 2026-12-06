/**
 * Day counts and coupon dates for the bond functions, on whole-day serials. Basis 0 is US 30/360
 * (NASD), 1 actual/actual, 2 actual/360, 3 actual/365 and 4 European 30/360. The rules are
 * Excel's as the ExcelFinancialFunctions library (fsprojects, tested against Excel) encodes them:
 * coupon dates step back from maturity month by month as .NET's AddMonths does, each step from the
 * last, and stay on a month's last day when maturity is one.
 */

import { actualCouponDayNumber, reportedCouponDate } from "./couponCalendar";
import { daysFromCivil, daysInMonth, serialFromCivil } from "./serialCalendar";
import { dayOf, isLastOfFebruary, isLastOfMonth, isLeapYear, thirtyDayCount, type Day } from "./dayCount";

export const US_30_360 = 0;
export const ACTUAL_ACTUAL = 1;
export const ACTUAL_360 = 2;
export const ACTUAL_365 = 3;
export const EUROPEAN_30_360 = 4;

const MONTHS_PER_YEAR = 12;
const DAYS_PER_MONTH_30 = 30;
const LAST_DAY_31 = 31;
const DAYS_PER_YEAR_360 = 360;
const DAYS_PER_YEAR_365 = 365;
const DAYS_PER_LEAP_YEAR = 366;
const FEBRUARY = 2;
const LEAP_DAY = 29;

export const serialOf = ({ year, month, day }: Day): number => serialFromCivil(year, month, day);

/** The date `months` months on, its day kept where the month has it, else the month's last day;
 *  on the month's last day whenever `lastDay` is set. */
export function shiftMonths(date: Day, months: number, lastDay: boolean): Day {
  const index = date.year * MONTHS_PER_YEAR + (date.month - 1) + months;
  const year = Math.floor(index / MONTHS_PER_YEAR);
  const month = index - year * MONTHS_PER_YEAR + 1;
  const length = daysInMonth(year, month);
  return { year, month, day: lastDay ? length : Math.min(date.day, length) };
}

/** US 30/360 days from `start` to `end`. `bothEnds` also moves an end on February's last day or the
 *  31st whatever the start, as Excel does for a coupon period's own length. */
export function us360Days(start: Day, end: Day, bothEnds: boolean): number {
  const endDay =
    (isLastOfFebruary(end) && (isLastOfFebruary(start) || bothEnds)) || (end.day === LAST_DAY_31 && (start.day >= DAYS_PER_MONTH_30 || bothEnds))
      ? DAYS_PER_MONTH_30
      : end.day;
  const startDay = start.day === LAST_DAY_31 || isLastOfFebruary(start) ? DAYS_PER_MONTH_30 : start.day;
  return thirtyDayCount(start, startDay, end, endDay);
}

/** European 30/360 days from `start` to `end`: a 31st is the 30th at either end. */
export const european360Days = (start: Day, end: Day): number =>
  thirtyDayCount(start, Math.min(start.day, DAYS_PER_MONTH_30), end, Math.min(end.day, DAYS_PER_MONTH_30));

/** The days from `start` to `end` a basis counts in a numerator. */
export function daysBetween(start: number, end: number, basis: number): number {
  if (basis === US_30_360) return us360Days(dayOf(start), dayOf(end), false);
  if (basis === EUROPEAN_30_360) return european360Days(dayOf(start), dayOf(end));
  return end - start;
}

/** Whether `to` is no more than a year after `from`. */
const withinAYear = (from: Day, to: Day): boolean =>
  from.year === to.year || (to.year === from.year + 1 && (from.month > to.month || (from.month === to.month && from.day >= to.day)));

/** Whether a 29 February falls between two dates in the same or consecutive years, Excel's way. */
function leapDayBetween(from: Day, to: Day): boolean {
  if (from.year === to.year) return isLeapYear(from.year) && from.month <= FEBRUARY && to.month > FEBRUARY;
  if (isLeapYear(from.year)) return from.month <= FEBRUARY;
  return isLeapYear(to.year) && to.month > FEBRUARY;
}

const countsLeapYear = (from: Day, to: Day): boolean =>
  (from.year === to.year && isLeapYear(from.year)) || (to.month === FEBRUARY && to.day === LEAP_DAY) || leapDayBetween(from, to);

/** The year length actual/actual divides by for a span: 365 or 366 within a year, else the
 *  average length of the calendar years it touches. */
function actualYearLength(start: number, end: number): number {
  const [from, to] = [dayOf(start), dayOf(end)];
  if (withinAYear(from, to)) return countsLeapYear(from, to) ? DAYS_PER_LEAP_YEAR : DAYS_PER_YEAR_365;
  // Gregorian year lengths: 1900 counts 365 days here though it has 366 serials.
  const firstJanuary = (year: number): number => daysFromCivil(year, 1, 1);
  return (firstJanuary(to.year + 1) - firstJanuary(from.year)) / (to.year - from.year + 1);
}

/** The year length a basis divides by, for the span from `start` to `end`. */
export function daysInYear(start: number, end: number, basis: number): number {
  if (basis === ACTUAL_ACTUAL) return actualYearLength(start, end);
  return basis === ACTUAL_365 ? DAYS_PER_YEAR_365 : DAYS_PER_YEAR_360;
}

export interface CouponPeriod {
  previous: number;
  next: number;
  /** The coupons from `next` to maturity, both included. */
  count: number;
}

/** The coupon period settlement falls in: stepping back from maturity until a date is on or
 *  before settlement. Settlement must be before maturity. */
export function couponPeriod(settlement: number, maturity: number, frequency: number): CouponPeriod {
  const step = MONTHS_PER_YEAR / frequency;
  const end = dayOf(maturity);
  const lastDay = isLastOfMonth(end);
  const walk = { front: end, trailing: end };
  while (serialOf(walk.front) > settlement) {
    walk.trailing = walk.front;
    walk.front = shiftMonths(walk.front, -step, lastDay);
  }
  const months = (end.year - walk.front.year) * MONTHS_PER_YEAR + (end.month - walk.front.month);
  return { previous: serialOf(walk.front), next: serialOf(walk.trailing), count: months / step };
}

/** COUPDAYS: the days in the coupon period settlement falls in. */
export function couponDays(period: CouponPeriod, frequency: number, basis: number): number {
  if (basis === ACTUAL_ACTUAL) return period.next - period.previous;
  return (basis === ACTUAL_365 ? DAYS_PER_YEAR_365 : DAYS_PER_YEAR_360) / frequency;
}

/** COUPDAYS's answer: the period's days, a start before Excel's calendar counted by its actual/actual day number. */
export const couponDaysAnswer = (period: CouponPeriod, frequency: number, basis: number): number =>
  couponDays({ ...period, previous: actualCouponDayNumber(period.previous) }, frequency, basis);

/** COUPDAYBS: the days from the coupon period's start, as COUPPCD reports it, to settlement. */
export const daysBeforeSettlement = (period: CouponPeriod, settlement: number, basis: number): number =>
  daysBetween(reportedCouponDate(period.previous), settlement, basis);

/** COUPDAYSNC: the days from settlement to the next coupon date. On US 30/360 it is the period's
 *  own 30/360 length less the days before settlement. */
export function daysToNextCoupon(period: CouponPeriod, settlement: number, basis: number): number {
  if (basis !== US_30_360) return daysBetween(settlement, period.next, basis);
  const [previous, next] = [dayOf(period.previous), dayOf(period.next)];
  return us360Days(previous, next, true) - us360Days(previous, dayOf(settlement), false);
}

/** The date a year after `serial`, 29 February moving to the 28th. */
export const yearAfter = (serial: number): number => serialOf(shiftMonths(dayOf(serial), MONTHS_PER_YEAR, false));
