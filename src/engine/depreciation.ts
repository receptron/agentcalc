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

/** The depreciation of each whole period up to `period`, the first `month` months long. */
function decliningPeriods(cost: number, rate: number, life: number, period: number, month: number): number[] {
  const first = (cost * rate * month) / MONTHS_PER_YEAR;
  return Array.from({ length: period - 1 }, (_, index) => index + 2).reduce(
    (amounts, current) => {
      const left = cost - amounts.reduce((sum, amount) => sum + amount, 0);
      const isExtraLastPeriod = current === life + 1;
      amounts.push(isExtraLastPeriod ? (left * rate * (MONTHS_PER_YEAR - month)) / MONTHS_PER_YEAR : left * rate);
      return amounts;
    },
    [first],
  );
}

/** DB: fixed-declining balance for `period` (whole, from 1), the first year `month` months long;
 *  with a short first year the last period is life + 1. */
export function decliningBalance(cost: number, salvage: number, life: number, period: number, month = MONTHS_PER_YEAR): Answer {
  const wholePeriod = Math.trunc(period);
  const lastPeriod = month === MONTHS_PER_YEAR ? life : life + 1;
  if (cost < 0 || salvage < 0 || life <= 0 || wholePeriod < 1 || wholePeriod > lastPeriod || month < 1 || month > MONTHS_PER_YEAR) return NUM_ERROR;
  // The rate divides salvage by cost.
  if (cost === 0) return DIV_ZERO_ERROR;
  return decliningPeriods(cost, decliningRate(cost, salvage, life), life, wholePeriod, Math.trunc(month)).at(-1) ?? 0;
}

/** DDB: double-declining (or `factor`) balance for `period`; the book value never drops below
 *  `salvage`. The depreciation before the period is the closed form, so a fractional period works.
 *  Every argument must be positive, salvage alone may be 0 (Microsoft's DDB page). */
export function doubleDecliningBalance(cost: number, salvage: number, life: number, period: number, factor = 2): Answer {
  if (cost <= 0 || salvage < 0 || life <= 0 || period <= 0 || period > life || factor <= 0) return NUM_ERROR;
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
