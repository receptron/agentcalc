/**
 * ODDFPRICE, ODDFYIELD, ODDLPRICE and ODDLYIELD: a bond whose first or last period is odd, as
 * Microsoft's pages define them, over quasi-coupon periods with the day counts of bondDayCount.ts.
 * Where a page leaves a choice open, Excel's as the ExcelFinancialFunctions library encodes it.
 * Pure: dates are whole-day serials already checked against the order the functions need.
 */

import { solveFalling } from "./bondMath";
import { ACTUAL_360, ACTUAL_365, ACTUAL_ACTUAL, couponDays, couponPeriod, daysBetween, serialOf, shiftMonths, US_30_360, us360Days } from "./bondDayCount";
import { dayOf, isLastOfMonth } from "./dayCount";
import { daysInMonth } from "./serialCalendar";
import { NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

const PAR = 100;
const MONTHS_PER_YEAR = 12;
const FEBRUARY = 2;
const SHORTEST_MONTH = 28;

export interface OddFirstBond {
  settlement: number;
  maturity: number;
  issue: number;
  firstCoupon: number;
  frequency: number;
  basis: number;
}

export interface OddLastBond {
  settlement: number;
  maturity: number;
  lastInterest: number;
  frequency: number;
  basis: number;
}

const daysAtLeastZero = (start: number, end: number, basis: number): number => Math.max(0, daysBetween(start, end, basis));

/** An odd last period's lengths: on US 30/360 both ends move, as for a coupon period's own length. */
const lastPeriodDays = (start: number, end: number, basis: number): number =>
  basis === US_30_360 ? Math.max(0, us360Days(dayOf(start), dayOf(end), true)) : daysAtLeastZero(start, end, basis);

const monthsPerCoupon = (frequency: number): number => MONTHS_PER_YEAR / frequency;

/** The date a coupon period before or after `serial`, its day kept where the month has it. */
const couponStep = (serial: number, frequency: number, direction: number): number =>
  serialOf(shiftMonths(dayOf(serial), direction * monthsPerCoupon(frequency), false));

/** The sum of `term(k)` for k = first…last. */
const sumOver = (first: number, last: number, term: (k: number) => number): number =>
  Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => term(first + index)).reduce((sum, value) => sum + value, 0);

/** Whether first_coupon lies on the schedule stepped back from maturity. */
export function onMaturitySchedule({ firstCoupon, maturity, frequency }: OddFirstBond): boolean {
  const period = couponPeriod(firstCoupon, maturity, frequency);
  return period.previous === firstCoupon;
}

/** What both first-period forms read: the coupon, the growth per period, and E, the days of the
 *  coupon period settlement falls in. */
interface FirstPeriodTerms {
  coupon: number;
  growth: number;
  periodDays: number;
}

/** ODDFPRICE with a short first period: issue is within one coupon period of first_coupon. */
function shortFirstPrice(bond: OddFirstBond, terms: FirstPeriodTerms, redemption: number): number {
  const { coupon, growth, periodDays } = terms;
  const coupons = couponPeriod(bond.settlement, bond.maturity, bond.frequency).count;
  const toFirst = daysAtLeastZero(bond.settlement, bond.firstCoupon, bond.basis) / periodDays;
  const firstLength = daysAtLeastZero(bond.issue, bond.firstCoupon, bond.basis) / periodDays;
  const accrued = daysAtLeastZero(bond.issue, bond.settlement, bond.basis) / periodDays;
  const later = sumOver(2, coupons, (k) => coupon / growth ** (k - 1 + toFirst));
  return redemption / growth ** (coupons - 1 + toFirst) + (coupon * firstLength) / growth ** toFirst + later - accrued * coupon;
}

/** The long first period's quasi-coupon periods, walked back from first_coupon: the days each
 *  counts and the days accrued in it, each over its normal length. */
function quasiCouponShares(bond: OddFirstBond, periodDays: number): { counted: number; accrued: number } {
  const quasiPeriods = couponPeriod(bond.issue, bond.firstCoupon, bond.frequency).count;
  const start = { late: bond.firstCoupon, counted: 0, accrued: 0 };
  return Array.from({ length: quasiPeriods }, (_, index) => quasiPeriods - index).reduce((state, index) => {
    const early = couponStep(state.late, bond.frequency, -1);
    const normal = bond.basis === ACTUAL_ACTUAL ? daysAtLeastZero(early, state.late, bond.basis) : periodDays;
    const counted = index > 1 ? normal : daysAtLeastZero(bond.issue, state.late, bond.basis);
    const accrued = daysAtLeastZero(Math.max(bond.issue, early), Math.min(bond.settlement, state.late), bond.basis);
    return { late: early, counted: state.counted + counted / normal, accrued: state.accrued + accrued / normal };
  }, start);
}

/** Whether the quasi-coupon dates stay on a month's last day: when first_coupon is one, or, Excel's
 *  way, when it is the 29th or 30th of a longer month other than February and settlement is a last day. */
function staysOnLastDay(firstCoupon: number, settlement: number): boolean {
  const first = dayOf(firstCoupon);
  if (isLastOfMonth(first)) return true;
  const lateInLongerMonth = first.month !== FEBRUARY && first.day > SHORTEST_MONTH && first.day < daysInMonth(first.year, first.month);
  return lateInLongerMonth && isLastOfMonth(dayOf(settlement));
}

/** Nq: the whole quasi-coupon periods from settlement to first_coupon, stepping forward. */
function wholeQuasiPeriods(bond: OddFirstBond): number {
  const lastDay = staysOnLastDay(bond.firstCoupon, bond.settlement);
  const start = shiftMonths(dayOf(bond.settlement), 0, lastDay);
  const walk = { date: shiftMonths(start, monthsPerCoupon(bond.frequency), lastDay), count: bond.settlement < serialOf(start) ? 1 : 0 };
  while (serialOf(walk.date) < bond.firstCoupon) {
    walk.date = shiftMonths(walk.date, monthsPerCoupon(bond.frequency), lastDay);
    walk.count += 1;
  }
  return walk.count;
}

/** DSC for a long first period: on actual/360 and actual/365 the days to the next quasi-coupon
 *  date, otherwise E less the days since the previous one. */
function daysToNextQuasiCoupon(bond: OddFirstBond, periodDays: number): number {
  const quasi = couponPeriod(bond.settlement, bond.firstCoupon, bond.frequency);
  if (bond.basis === ACTUAL_360 || bond.basis === ACTUAL_365) return daysAtLeastZero(bond.settlement, quasi.next, bond.basis);
  return periodDays - daysBetween(quasi.previous, bond.settlement, bond.basis);
}

/** ODDFPRICE with a long first period: issue is more than one coupon period before first_coupon. */
function longFirstPrice(bond: OddFirstBond, terms: FirstPeriodTerms, redemption: number): number {
  const { coupon, growth, periodDays } = terms;
  const shares = quasiCouponShares(bond, periodDays);
  const ahead = daysToNextQuasiCoupon(bond, periodDays) / periodDays + wholeQuasiPeriods(bond);
  const coupons = couponPeriod(bond.firstCoupon, bond.maturity, bond.frequency).count;
  const later = sumOver(1, coupons, (k) => coupon / growth ** (k + ahead));
  return redemption / growth ** (ahead + coupons) + (coupon * shares.counted) / growth ** ahead + later - coupon * shares.accrued;
}

/** ODDFPRICE: the price per 100 of face value at yield `yld`. */
export function oddFirstPrice(bond: OddFirstBond, rate: number, yld: number, redemption: number): number {
  const periodDays = couponDays(couponPeriod(bond.settlement, bond.firstCoupon, bond.frequency), bond.frequency, bond.basis);
  const terms = { coupon: (PAR * rate) / bond.frequency, growth: 1 + yld / bond.frequency, periodDays };
  const firstLength = daysAtLeastZero(bond.issue, bond.firstCoupon, bond.basis);
  return firstLength < periodDays ? shortFirstPrice(bond, terms, redemption) : longFirstPrice(bond, terms, redemption);
}

/** ODDFYIELD: the yield ODDFPRICE answers `price` at; #NUM! when there is none. */
export function oddFirstYield(bond: OddFirstBond, rate: number, price: number, redemption: number): number | SpreadsheetError {
  const yld = solveFalling((value) => oddFirstPrice(bond, rate, value, redemption), price, -bond.frequency);
  return yld ?? NUM_ERROR;
}

/** The odd last period's quasi-coupon periods, walked forward from last_interest: the days each
 *  counts, those accrued before settlement and those left after it, each over its normal length. */
function lastPeriodShares(bond: OddLastBond): { counted: number; accrued: number; remaining: number } {
  const quasiPeriods = couponPeriod(bond.lastInterest, bond.maturity, bond.frequency).count;
  const start = { early: bond.lastInterest, counted: 0, accrued: 0, remaining: 0 };
  return Array.from({ length: quasiPeriods }, (_, index) => index + 1).reduce((state, index) => {
    const late = couponStep(state.early, bond.frequency, 1);
    const normal = lastPeriodDays(state.early, late, bond.basis);
    const counted = index < quasiPeriods ? normal : lastPeriodDays(state.early, bond.maturity, bond.basis);
    const accrued = late < bond.settlement ? counted : daysAtLeastZero(state.early, bond.settlement, bond.basis);
    const remaining = daysAtLeastZero(Math.max(bond.settlement, state.early), Math.min(bond.maturity, late), bond.basis);
    return {
      early: late,
      counted: state.counted + counted / normal,
      accrued: state.accrued + accrued / normal,
      remaining: state.remaining + remaining / normal,
    };
  }, start);
}

/** ODDLPRICE: the price per 100 of face value at yield `yld`. */
export function oddLastPrice(bond: OddLastBond, rate: number, yld: number, redemption: number): number {
  const coupon = (PAR * rate) / bond.frequency;
  const shares = lastPeriodShares(bond);
  return (shares.counted * coupon + redemption) / ((shares.remaining * yld) / bond.frequency + 1) - shares.accrued * coupon;
}

/** ODDLYIELD: the yield, in Microsoft's closed form; #NUM! when the basis counts no day left
 *  before maturity, where ODDLPRICE is the same at every yield. */
export function oddLastYield(bond: OddLastBond, rate: number, price: number, redemption: number): number | SpreadsheetError {
  const coupon = (PAR * rate) / bond.frequency;
  const shares = lastPeriodShares(bond);
  if (shares.remaining === 0) return NUM_ERROR;
  const paid = shares.accrued * coupon + price;
  return ((shares.counted * coupon + redemption - paid) / paid) * (bond.frequency / shares.remaining);
}
