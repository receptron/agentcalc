/**
 * ACCRINT: the interest a periodic-coupon security has accrued at settlement, in coupons, on the
 * quasi-coupon grid that steps from first_interest by 12 / frequency months (on the month's last
 * day when first_interest is one). Ported from Formulon's `accrint_periods`
 * (src/eval/builtins/financial_accrual.cpp, Apache-2.0), which follows Excel's recorded answers.
 *
 * The period holding settlement counts its days from its start (or from issue, when issue is
 * later) to settlement over the period's length. With calc_method TRUE and settlement after
 * first_interest that period is found walking forward from first_interest; otherwise it is the
 * period ending at first_interest. Walking back from its start to issue, the period holding issue
 * adds the part after issue and each whole period before it 1 (calc_method TRUE) or 0 (FALSE).
 */

import { ACTUAL_ACTUAL, ACTUAL_360, ACTUAL_365, EUROPEAN_30_360, US_30_360, serialOf, shiftMonths, us360Days, european360Days } from "./bondDayCount";
import { dayOf, isLastOfMonth } from "./dayCount";

const MONTHS_PER_YEAR = 12;
const DAYS_PER_YEAR_360 = 360;
const DAYS_PER_YEAR_365 = 365;
/** Serial 1, 1900-01-01: a grid date before it is no date, so the answer is #NUM!. */
const FIRST_SERIAL = 1;

export interface AccrualTerms {
  issue: number;
  firstInterest: number;
  settlement: number;
  rate: number;
  par: number;
  frequency: number;
  basis: number;
  fromIssue: boolean;
}

/** The quasi-coupon grid: its step in months and whether its dates sit on a month's last day. */
interface Grid {
  step: number;
  lastDay: boolean;
}

const gridOf = (terms: AccrualTerms): Grid => ({ step: MONTHS_PER_YEAR / terms.frequency, lastDay: isLastOfMonth(dayOf(terms.firstInterest)) });

/** The grid date `periods` periods from `serial`, each step taken from the last. */
const stepped = (serial: number, periods: number, grid: Grid): number => serialOf(shiftMonths(dayOf(serial), periods * grid.step, grid.lastDay));

/** The days from `start` to `end` a basis counts: actual on bases 1–3, else 30/360 (US on basis 0
 *  and, for a period's own length, basis 2). `periodEnd` moves an end on February's last day or the
 *  31st whatever the start, as Excel does for a whole period's length. */
function countedDays(start: number, end: number, basis: number, periodEnd: boolean): number {
  if (basis === EUROPEAN_30_360) return european360Days(dayOf(start), dayOf(end));
  if (basis === US_30_360 || (periodEnd && basis === ACTUAL_360)) return us360Days(dayOf(start), dayOf(end), periodEnd);
  return end - start;
}

/** The length of the period holding settlement: 360 (365 on basis 3) over frequency, or on
 *  actual/actual the actual length of the grid period, counted back from first_interest, that
 *  holds `start` (the period ending at first_interest when `start` is after it). */
function settlementPeriodLength(start: number, terms: AccrualTerms, grid: Grid): number {
  if (terms.basis === ACTUAL_365) return DAYS_PER_YEAR_365 / terms.frequency;
  if (terms.basis !== ACTUAL_ACTUAL) return DAYS_PER_YEAR_360 / terms.frequency;
  const walk = { current: terms.firstInterest, previous: stepped(terms.firstInterest, -1, grid) };
  while (walk.previous > start) {
    walk.current = walk.previous;
    walk.previous = stepped(walk.current, -1, grid);
  }
  return walk.current - walk.previous;
}

/** The start of the period holding settlement. */
function settlementPeriodStart(terms: AccrualTerms, grid: Grid): number {
  if (terms.settlement <= terms.firstInterest || !terms.fromIssue) return stepped(terms.firstInterest, -1, grid);
  const walk = { start: terms.firstInterest, next: stepped(terms.firstInterest, 1, grid) };
  while (walk.next < terms.settlement) {
    walk.start = walk.next;
    walk.next = stepped(walk.start, 1, grid);
  }
  return walk.start;
}

/** The share of the period holding settlement: its days from start, or from issue, to settlement. */
function settlementShare(start: number, terms: AccrualTerms, grid: Grid): number {
  const days = countedDays(Math.max(start, terms.issue), terms.settlement, terms.basis, false);
  return days / settlementPeriodLength(start, terms, grid);
}

/** An earlier period's share: the part after issue when issue falls inside it, else 1 or 0. */
function earlierShare(front: number, trailing: number, terms: AccrualTerms): number {
  if (terms.issue <= front) return terms.fromIssue ? 1 : 0;
  const length = terms.basis === ACTUAL_365 ? DAYS_PER_YEAR_365 / terms.frequency : countedDays(front, trailing, terms.basis, true);
  return countedDays(terms.issue, trailing, terms.basis, false) / length;
}

/** The periods before `start` back to the one holding issue: their shares, and the earliest
 *  grid date reached. */
function earlierShares(start: number, terms: AccrualTerms, grid: Grid): { total: number; front: number } {
  const walk = { front: start, total: 0 };
  while (walk.front > terms.issue) {
    const trailing = walk.front;
    walk.front = stepped(trailing, -1, grid);
    walk.total += earlierShare(walk.front, trailing, terms);
  }
  return walk;
}

/** The coupons accrued, or NaN when the grid reaches back before the first date. */
export function accruedCoupons(terms: AccrualTerms): number {
  const grid = gridOf(terms);
  const start = settlementPeriodStart(terms, grid);
  const earlier = earlierShares(start, terms, grid);
  return earlier.front < FIRST_SERIAL ? Number.NaN : settlementShare(start, terms, grid) + earlier.total;
}

/** ACCRINT for terms already checked: issue before settlement, rate and par above 0. */
export const accruedInterest = (terms: AccrualTerms): number => ((terms.par * terms.rate) / terms.frequency) * accruedCoupons(terms);
