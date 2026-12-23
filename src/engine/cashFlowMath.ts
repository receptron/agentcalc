/**
 * CUMIPMT, CUMPRINC, MIRR, XNPV and XIRR, as Microsoft's pages define them. Pure: numbers in, a
 * number or the error Excel answers out.
 */

import { computeIpmt, computePpmt } from "./financial-math";
import { isExcelDate } from "./dayCount";
import { aboveMinusOne, datedBisection, firstRoot, newtonRoot, type DatedResidual, type Series } from "./rateSearch";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

type Answer = number | SpreadsheetError;

const DAYS_PER_YEAR = 365;
const XIRR_DEFAULT_GUESS = 0.1;
/** Excel's XIRR search starts from this rate when the guess is 0. */
const XIRR_ZERO_GUESS = 1e-5;

interface CumulativeLoan {
  rate: number;
  nper: number;
  pv: number;
  startPeriod: number;
  endPeriod: number;
  type: number;
}

/** The whole periods start…end, or null where Excel answers #NUM!: start is rounded up and end down
 *  once both are checked against each other and nper as written (`CUMIPMT(…,5.1,5,…)` is #NUM!),
 *  nper is used as written, and type must be exactly 0 or 1. */
function cumulativePeriods({ rate, nper, pv, startPeriod, endPeriod, type }: CumulativeLoan): number[] | null {
  if (rate <= 0 || nper <= 0 || pv <= 0 || (type !== 0 && type !== 1)) return null;
  if (startPeriod < 1 || startPeriod > endPeriod || endPeriod > nper) return null;
  const start = Math.ceil(startPeriod);
  const end = Math.floor(endPeriod);
  if (start > end) return null;
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

const cumulative =
  (part: (rate: number, per: number, nper: number, pv: number, fv: number, type: number) => number) =>
  (loan: CumulativeLoan): Answer => {
    const periods = cumulativePeriods(loan);
    if (periods === null) return NUM_ERROR;
    return periods.reduce((sum, per) => sum + part(loan.rate, per, loan.nper, loan.pv, 0, loan.type), 0);
  };

/** CUMIPMT: the interest paid from start_period to end_period. */
export const cumulativeInterest = cumulative(computeIpmt);

/** CUMPRINC: the principal paid from start_period to end_period. */
export const cumulativePrincipal = cumulative(computePpmt);

/** The values of one sign discounted to period 0 at `rate`, the first undiscounted, or null when a
 *  value meets a discount factor of 0. */
function discountedOfSign(values: number[], rate: number, ofSign: (value: number) => boolean): number | null {
  const sum = values.reduce((total, value, period) => (ofSign(value) ? total + value / (1 + rate) ** period : total), 0);
  return Number.isFinite(sum) ? sum : null;
}

/** MIRR: outflows financed at `financeRate`, inflows reinvested at `reinvestRate`. #DIV/0! without an
 *  outflow, for fewer than two values, for a reinvestment rate of -1, when a value meets a discount
 *  factor of 0, or when the outflows discount to 0; #NUM! when the root is not real. Outflows alone
 *  answer -1, as Excel does. */
export function modifiedIrr(values: number[], financeRate: number, reinvestRate: number): Answer {
  const periods = values.length;
  if (periods < 2 || reinvestRate === -1 || !values.some((value) => value < 0)) return DIV_ZERO_ERROR;
  const reinvested = discountedOfSign(values, reinvestRate, (value) => value > 0);
  const financed = discountedOfSign(values, financeRate, (value) => value < 0);
  if (reinvested === null || financed === null || financed === 0) return DIV_ZERO_ERROR;
  const grown = reinvested * (1 + reinvestRate) ** (periods - 1);
  const answer = (-grown / financed) ** (1 / (periods - 1)) - 1;
  return Number.isFinite(answer) ? answer : NUM_ERROR;
}

/** The years from the first date to each date, the dates taken as whole days; null where Excel
 *  answers #NUM! (counts differ, a date before serial 0, or a date before the first unless
 *  `earlierTaken`: XIRR discounts such a date with a negative exponent). */
function yearsFromFirst(values: number[], dates: number[], earlierTaken = false): number[] | null {
  const days = dates.map(Math.trunc);
  const first = days[0];
  if (first === undefined || values.length !== days.length || dates.some((date) => date < 0)) return null;
  if (!earlierTaken && days.some((day) => day < first)) return null;
  return days.map((day) => (day - first) / DAYS_PER_YEAR);
}

/** A date past 9999-12-31, which is #VALUE! (one before serial 0 is #NUM!, as yearsFromFirst says). */
const beyondCalendar = (dates: number[]): boolean => dates.some((date) => !(date < 0) && !isExcelDate(date));

/** XNPV's sum and its derivative in the rate, over the years each value lies from the first. */
function datedSeries(values: number[], years: number[], rate: number): { npv: number; dnpv: number } {
  return values.reduce(
    (series, value, index) => {
      const t = years[index] ?? 0;
      return { npv: series.npv + value / (1 + rate) ** t, dnpv: series.dnpv - (t * value) / (1 + rate) ** (t + 1) };
    },
    { npv: 0, dnpv: 0 },
  );
}

/** Whether XNPV refuses its rate with #NUM!: Excel takes none but a positive one, though 0 would
 *  only add the values up. */
export const xnpvRateRefused = (rate: number): boolean => !(rate > 0);

/** XNPV: the values discounted at `rate` by the years since the first date. */
export function datedNpv(rate: number, values: number[], dates: number[]): Answer {
  if (xnpvRateRefused(rate)) return NUM_ERROR;
  if (beyondCalendar(dates)) return VALUE_ERROR;
  const years = yearsFromFirst(values, dates);
  return years === null ? NUM_ERROR : datedSeries(values, years, rate).npv;
}

/** XNPV's sum and slope as a root search reads them; null where either is not finite. */
const datedRootSeries =
  (values: number[], years: number[]): Series =>
  (rate) => {
    const { npv, dnpv } = datedSeries(values, years, rate);
    return Number.isFinite(npv) && Number.isFinite(dnpv) ? { value: npv, slope: dnpv } : null;
  };

/** The sizes of the discounted terms XNPV adds up. */
const datedTermSizes =
  (values: number[], years: number[]) =>
  (rate: number): number[] =>
    values.map((value, index) => Math.abs(value) / (1 + rate) ** (years[index] ?? 0));

/** The series as Excel's XIRR search reads it: the first value, and the later values discounted in
 *  listed order, failing on a discount factor that is not finite or is 0. */
export function datedResidual(values: number[], years: number[]): DatedResidual {
  const later = (rate: number): number | null =>
    years.slice(1).reduce<number | null>((total, t, index) => {
      const factor = (rate + 1) ** t;
      return total === null || !Number.isFinite(factor) || factor === 0 ? null : (values[index + 1] ?? 0) / factor + total;
    }, 0);
  return { first: values[0] ?? 0, later };
}

/** Where XIRR answers without searching: #VALUE! past 9999-12-31; #NUM! for dates refused, a guess
 *  at or below -1, or values without both signs; #N/A for a single value. Else the years. */
function datedIrrRefusal(values: number[], dates: number[], guess: number): SpreadsheetError | number[] {
  if (beyondCalendar(dates)) return VALUE_ERROR;
  const years = yearsFromFirst(values, dates, true);
  if (years === null || !(guess > -1)) return NUM_ERROR;
  if (values.length < 2) return NA_ERROR;
  return values.some((value) => value > 0) && values.some((value) => value < 0) ? years : NUM_ERROR;
}

/** Newton's method from the guess, as XIRR answered before it followed Excel's search: stopped where
 *  a step leaves the rates above -1, and not run with a date before the first, where Excel's #NUM!
 *  stands. */
const datedNewton = (series: Series, years: number[], guess: number) => (): number | null =>
  years.every((t) => t >= 0) ? newtonRoot(aboveMinusOne(series), guess) : null;

/** XIRR: the rate at which XNPV is 0. The root Excel's bisection finds from `guess`, else Newton's,
 *  carried to full precision; #NUM! when neither finds one. */
export function datedIrr(values: number[], dates: number[], guess = XIRR_DEFAULT_GUESS): Answer {
  const years = datedIrrRefusal(values, dates, guess);
  if (!Array.isArray(years)) return years;
  const series = datedRootSeries(values, years);
  const laterSum = values.slice(1).reduce((sum, value) => value + sum, 0);
  const start = guess === 0 ? XIRR_ZERO_GUESS : guess;
  const candidates = [() => datedBisection(datedResidual(values, years), laterSum, start), datedNewton(series, years, guess)];
  return firstRoot(series, datedTermSizes(values, years), candidates) ?? NUM_ERROR;
}
