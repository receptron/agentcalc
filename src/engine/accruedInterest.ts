/**
 * ACCRINT: the interest a periodic-coupon security has accrued at settlement, as a sum of fractions
 * of quasi-coupon periods (Microsoft's formula). The periods step from first_interest by
 * 12 / frequency months, on the month's last day when first_interest is one.
 *
 * Settlement on or before first_interest follows Excel as the ExcelFinancialFunctions library
 * encodes it: the fraction of the period ending at first_interest up to settlement, then for each
 * earlier period issue falls before, the part after issue, and for each earlier period wholly after
 * issue, 1 when interest runs from issue (calc_method TRUE) and 0 when it does not. Settlement after
 * first_interest adds a 1 for each whole period after first_interest and the fraction of the period
 * settlement falls in; with calc_method FALSE, interest runs from first_interest only.
 */

import {
  ACTUAL_365,
  ACTUAL_ACTUAL,
  couponDays,
  daysBetween,
  european360Days,
  serialOf,
  shiftMonths,
  US_30_360,
  EUROPEAN_30_360,
  us360Days,
} from "./bondDayCount";
import { dayOf, isLastOfMonth } from "./dayCount";

const MONTHS_PER_YEAR = 12;
const DAYS_PER_YEAR_365 = 365;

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

/** The length an earlier quasi-coupon period counts in a fraction's denominator. */
function earlierPeriodLength(front: number, trailing: number, terms: AccrualTerms): number {
  const [start, end] = [dayOf(front), dayOf(trailing)];
  if (terms.basis === US_30_360) return us360Days(start, end, true);
  if (terms.basis === EUROPEAN_30_360) return european360Days(start, end);
  if (terms.basis === ACTUAL_365) return DAYS_PER_YEAR_365 / terms.frequency;
  return terms.basis === ACTUAL_ACTUAL ? trailing - front : us360Days(start, end, false);
}

/** An earlier period's share: whole (or nothing, from first_interest) when issue is on or before
 *  its start, else the part after issue. */
function earlierShare(front: number, trailing: number, terms: AccrualTerms): number {
  if (terms.issue <= front) return terms.fromIssue ? 1 : 0;
  return daysBetween(terms.issue, trailing, terms.basis) / earlierPeriodLength(front, trailing, terms);
}

/** The periods before `start` back to issue, stepping back by `step` months: their shares. */
function sharesBeforeStart(start: number, terms: AccrualTerms, step: number, lastDay: boolean): number {
  const walk = { front: start, total: 0 };
  while (walk.front > terms.issue) {
    const trailing = walk.front;
    walk.front = serialOf(shiftMonths(dayOf(walk.front), -step, lastDay));
    walk.total += earlierShare(walk.front, trailing, terms);
  }
  return walk.total;
}

/** The fraction of the period from `previous` to `next` up to `upTo`, counted from `from`. */
const periodShare = (previous: number, next: number, from: number, upTo: number, terms: AccrualTerms): number =>
  daysBetween(Math.max(from, previous), upTo, terms.basis) / couponDays({ previous, next, count: 1 }, terms.frequency, terms.basis);

/** The shares from issue to `upTo`, on or before first_interest. */
function sharesToFirstInterest(upTo: number, terms: AccrualTerms, step: number, lastDay: boolean): number {
  const start = serialOf(shiftMonths(dayOf(terms.firstInterest), -step, lastDay));
  return periodShare(start, terms.firstInterest, terms.issue, upTo, terms) + sharesBeforeStart(start, terms, step, lastDay);
}

/** The shares of the periods after first_interest up to settlement: 1 for each whole one, then the part. */
function sharesAfterFirstInterest(terms: AccrualTerms, step: number, lastDay: boolean): number {
  const walk = { previous: terms.firstInterest, next: serialOf(shiftMonths(dayOf(terms.firstInterest), step, lastDay)), whole: 0 };
  while (walk.next < terms.settlement) {
    walk.previous = walk.next;
    walk.next = serialOf(shiftMonths(dayOf(walk.next), step, lastDay));
    walk.whole += 1;
  }
  return walk.whole + periodShare(walk.previous, walk.next, walk.previous, terms.settlement, terms);
}

/** ACCRINT for terms already checked: issue before settlement, rate and par above 0. */
export function accruedInterest(terms: AccrualTerms): number {
  const step = MONTHS_PER_YEAR / terms.frequency;
  const lastDay = isLastOfMonth(dayOf(terms.firstInterest));
  const shares =
    terms.settlement <= terms.firstInterest
      ? sharesToFirstInterest(terms.settlement, terms, step, lastDay)
      : (terms.fromIssue ? sharesToFirstInterest(terms.firstInterest, terms, step, lastDay) : 0) + sharesAfterFirstInterest(terms, step, lastDay);
  return ((terms.par * terms.rate) / terms.frequency) * shares;
}
