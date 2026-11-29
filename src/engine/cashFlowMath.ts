/**
 * CUMIPMT, CUMPRINC, MIRR, XNPV and XIRR, as Microsoft's pages define them. Pure: numbers in, a
 * number or the error Excel answers out.
 */

import { computeIpmt, computePpmt, NEWTON_MAX_ITERATIONS, NEWTON_TOLERANCE } from "./financial-math";
import { isExcelDate } from "./dayCount";
import { DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

type Answer = number | SpreadsheetError;

const DAYS_PER_YEAR = 365;
const XIRR_DEFAULT_GUESS = 0.1;

interface CumulativeLoan {
  rate: number;
  nper: number;
  pv: number;
  startPeriod: number;
  endPeriod: number;
  type: number;
}

/** The loan with nper, the periods and type truncated, as Excel reads them. */
const truncatedLoan = (loan: CumulativeLoan): CumulativeLoan => ({
  ...loan,
  nper: Math.trunc(loan.nper),
  startPeriod: Math.trunc(loan.startPeriod),
  endPeriod: Math.trunc(loan.endPeriod),
  type: Math.trunc(loan.type),
});

/** The whole periods start…end, or null where Excel answers #NUM!. */
function cumulativePeriods({ rate, nper, pv, startPeriod: start, endPeriod: end, type }: CumulativeLoan): number[] | null {
  if (rate <= 0 || nper <= 0 || pv <= 0 || start < 1 || end < start || end > nper || (type !== 0 && type !== 1)) return null;
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

const cumulative =
  (part: (rate: number, per: number, nper: number, pv: number, fv: number, type: number) => number) =>
  (written: CumulativeLoan): Answer => {
    const loan = truncatedLoan(written);
    const periods = cumulativePeriods(loan);
    if (periods === null) return NUM_ERROR;
    return periods.reduce((sum, per) => sum + part(loan.rate, per, loan.nper, loan.pv, 0, loan.type), 0);
  };

/** CUMIPMT: the interest paid from start_period to end_period. */
export const cumulativeInterest = cumulative(computeIpmt);

/** CUMPRINC: the principal paid from start_period to end_period. */
export const cumulativePrincipal = cumulative(computePpmt);

/** The value of `amounts` at period 0 discounted at `rate`, the first at period 1 (as NPV counts). */
const presentValue = (rate: number, amounts: number[]): number => amounts.reduce((sum, amount, index) => sum + amount / (1 + rate) ** (index + 1), 0);

/** MIRR: outflows financed at `financeRate`, inflows reinvested at `reinvestRate`; #DIV/0! without
 *  both an inflow and an outflow, or when a rate of -1 leaves the formula dividing by zero. */
export function modifiedIrr(values: number[], financeRate: number, reinvestRate: number): Answer {
  const inflows = values.map((value) => (value > 0 ? value : 0));
  const outflows = values.map((value) => (value < 0 ? value : 0));
  if (!inflows.some((value) => value > 0) || !outflows.some((value) => value < 0)) return DIV_ZERO_ERROR;
  const periods = values.length;
  const grown = presentValue(reinvestRate, inflows) * (1 + reinvestRate) ** periods;
  const financed = presentValue(financeRate, outflows) * (1 + financeRate);
  const answer = (-grown / financed) ** (1 / (periods - 1)) - 1;
  return Number.isFinite(answer) ? answer : DIV_ZERO_ERROR;
}

/** The years from the first date to each date, the dates taken as whole days; null where Excel
 *  answers #NUM! (counts differ, or a date before the first). */
function yearsFromFirst(values: number[], dates: number[]): number[] | null {
  const days = dates.map(Math.trunc);
  const first = days[0];
  if (first === undefined || values.length !== days.length || days.some((day) => day < first)) return null;
  return days.map((day) => (day - first) / DAYS_PER_YEAR);
}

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

/** XNPV: the values discounted at `rate` by the years since the first date; a date that is none
 *  of Excel's (before serial 0, after 9999-12-31) is #VALUE!. */
export function datedNpv(rate: number, values: number[], dates: number[]): Answer {
  if (!dates.every(isExcelDate)) return VALUE_ERROR;
  const years = yearsFromFirst(values, dates);
  if (years === null || rate <= -1) return NUM_ERROR;
  return datedSeries(values, years, rate).npv;
}

/** XIRR: the rate at which XNPV is 0, by Newton's method from `guess`; #NUM! without both a
 *  positive and a negative value, or when it does not settle. */
export function datedIrr(values: number[], dates: number[], guess = XIRR_DEFAULT_GUESS): Answer {
  if (!dates.every(isExcelDate)) return VALUE_ERROR;
  const years = yearsFromFirst(values, dates);
  if (years === null || !values.some((value) => value > 0) || !values.some((value) => value < 0)) return NUM_ERROR;
  const state = { rate: guess };
  for (let step = 0; step < NEWTON_MAX_ITERATIONS; step += 1) {
    const { npv, dnpv } = datedSeries(values, years, state.rate);
    if (Math.abs(npv) < NEWTON_TOLERANCE) return state.rate;
    const next = state.rate - npv / dnpv;
    if (!Number.isFinite(next) || next <= -1) return NUM_ERROR;
    if (Math.abs(next - state.rate) < NEWTON_TOLERANCE) return next;
    state.rate = next;
  }
  return NUM_ERROR;
}
