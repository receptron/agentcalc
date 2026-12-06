/**
 * Depreciation and rate conversion as Microsoft's SLN, SYD, DB, DDB, EFFECT and NOMINAL pages
 * define them. Pure: numbers in, a number or the error Excel answers out.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

type Answer = number | SpreadsheetError;

const MONTHS_PER_YEAR = 12;
const DB_RATE_DECIMALS = 3;
const DB_RATE_SCALE = 10 ** DB_RATE_DECIMALS;

/** SLN: the same depreciation each period. */
export function straightLine(cost: number, salvage: number, life: number): Answer {
  return life === 0 ? DIV_ZERO_ERROR : (cost - salvage) / life;
}

/** SYD: sum-of-years' digits, period `per` of `life`. */
export function sumOfYearsDigits(cost: number, salvage: number, life: number, per: number): Answer {
  if (life <= 0 || per <= 0 || per > life) return NUM_ERROR;
  return ((cost - salvage) * (life - per + 1) * 2) / (life * (life + 1));
}

/** DB's rate, rounded to three decimals as Excel rounds it. */
const decliningRate = (cost: number, salvage: number, life: number): number => Math.round((1 - (salvage / cost) ** (1 / life)) * DB_RATE_SCALE) / DB_RATE_SCALE;

/** The whole years at or past which DB's life or period is #NUM!, as Excel counts them (2^32). */
const DB_MAX_WHOLE_YEARS = 2 ** 32;

/** What is left of `cost` after `periods` whole periods, the first `month` months long. A period that
 *  takes nothing more, or a value grown past every number, ends the walk early, so a long life costs no more steps
 *  than the value takes to settle. */
function decliningBookValue(cost: number, rate: number, month: number, periods: number): number {
  const spent = { total: (cost * rate * month) / MONTHS_PER_YEAR };
  // A loop rather than an array: periods may run to 2^32, most of them after the value has settled.
  for (let period = 2; period <= periods; period += 1) {
    const amount = (cost - spent.total) * rate;
    spent.total += amount;
    if (amount === 0 || !Number.isFinite(spent.total)) break;
  }
  return cost - spent.total;
}

/** The depreciation of whole period `period`, the first `month` months long; a period past the
 *  life's whole years is the partial last one, the months the first year left out. */
function decliningPeriod(cost: number, rate: number, wholeLife: number, period: number, month: number): number {
  if (period > wholeLife) return (decliningBookValue(cost, rate, month, period - 1) * rate * (MONTHS_PER_YEAR - month)) / MONTHS_PER_YEAR;
  if (period <= 1) return (cost * rate * month) / MONTHS_PER_YEAR;
  return decliningBookValue(cost, rate, month, period - 1) * rate;
}

/** Whether DB refuses its arguments: month and period are counted in whole months and years (a
 *  period below 1 is the first), and a period past the life is only the partial last year that a
 *  first year shorter than 12 months leaves. */
function decliningRefused(cost: number, salvage: number, life: number, period: number, month: number): boolean {
  if (cost < 0 || salvage < 0 || life <= 0 || period <= 0 || month < 1 || month > MONTHS_PER_YEAR) return true;
  const wholeLife = Math.trunc(life);
  const wholePeriod = Math.trunc(period);
  if (wholeLife >= DB_MAX_WHOLE_YEARS || wholePeriod >= DB_MAX_WHOLE_YEARS) return true;
  return wholePeriod > wholeLife && (month === MONTHS_PER_YEAR || wholePeriod > wholeLife + 1);
}

/** DB: fixed-declining balance for `period`, the first year `month` months long (both counted
 *  whole); a cost of 0 depreciates nothing. */
export function decliningBalance(cost: number, salvage: number, life: number, period: number, month = MONTHS_PER_YEAR): Answer {
  const wholeMonth = Math.trunc(month);
  if (decliningRefused(cost, salvage, life, period, wholeMonth)) return NUM_ERROR;
  if (cost === 0) return 0;
  const amount = decliningPeriod(cost, decliningRate(cost, salvage, life), Math.trunc(life), Math.trunc(period), wholeMonth);
  return Number.isFinite(amount) ? amount : NUM_ERROR;
}

/** DDB: double-declining (or `factor`) balance for `period`; the book value never drops below
 *  `salvage`. The depreciation before the period is the closed form, so a fractional period works.
 *  Every argument must be positive but cost and salvage, which may be 0; a cost of 0 depreciates nothing. */
export function doubleDecliningBalance(cost: number, salvage: number, life: number, period: number, factor = 2): Answer {
  if (cost < 0 || salvage < 0 || life <= 0 || period <= 0 || period > life || factor <= 0) return NUM_ERROR;
  const rate = Math.min(factor / life, 1);
  // A period inside the first is the first, as Excel counts it.
  const before = cost * (1 - (1 - rate) ** (Math.max(period, 1) - 1));
  return Math.max(0, Math.min((cost - before) * rate, cost - salvage - before));
}

/** EFFECT: the effective annual rate of a nominal one compounded `periodsPerYear` times. */
export function effectiveRate(nominal: number, periodsPerYear: number): Answer {
  const periods = Math.trunc(periodsPerYear);
  if (nominal <= 0 || periods < 1) return NUM_ERROR;
  return (1 + nominal / periods) ** periods - 1;
}

/** NOMINAL: the nominal annual rate whose compounding gives `effective`. */
export function nominalRate(effective: number, periodsPerYear: number): Answer {
  const periods = Math.trunc(periodsPerYear);
  if (effective <= 0 || periods < 1) return NUM_ERROR;
  return periods * ((1 + effective) ** (1 / periods) - 1);
}
