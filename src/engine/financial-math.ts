/**
 * Annuity math for the financial functions, as pure numeric helpers.
 *
 * Excel's cash-flow sign convention: money received is positive, money paid out
 * is negative — so a loan's `pv` is positive and its payment and interest come
 * back negative. Keeping the per-period split as plain number-in / number-out
 * functions lets it be tested against known Excel values without routing string
 * arguments back through the formula evaluator.
 */

import { firstRoot, newtonRoot, secantSearch, type Residual, type Series } from "./rateSearch";
import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

/** Future value after `nper` periods. `type` is 0 (end of period) or 1 (begin). */
export function computeFv(rate: number, nper: number, pmt: number, pv: number, type: number): number {
  if (rate === 0) return -(pv + pmt * nper);
  const growth = Math.pow(1 + rate, nper);
  return -pv * growth - (pmt * (growth - 1) * (1 + rate * type)) / rate;
}

/** Constant per-period payment amortising a present value `pv` to `fv`. */
export function computePmt(rate: number, nper: number, pv: number, fv: number, type: number): number {
  if (rate === 0) return -(fv + pv) / nper;
  const growth = Math.pow(1 + rate, nper);
  return (-rate * (fv + pv * growth)) / ((growth - 1) * (1 + rate * type));
}

/** Interest portion of the `per`-th payment. */
export function computeIpmt(rate: number, per: number, nper: number, pv: number, fv: number, type: number): number {
  const pmt = computePmt(rate, nper, pv, fv, type);
  if (per === 1 && type === 1) return 0;
  // Interest is the rate applied to the balance outstanding over the period before the payment.
  // computeFv carries the payment-negative sign, so the product is a (negative) cash outflow. Paid
  // at the start (type 1), period `per`'s payment settles the interest of period per - 1, accrued
  // on the balance left once that period's own payment was made at its start.
  if (type === 1) return (computeFv(rate, per - 2, pmt, pv, 1) - pmt) * rate;
  return computeFv(rate, per - 1, pmt, pv, 0) * rate;
}

/** Principal portion of the `per`-th payment (total payment minus interest). */
export function computePpmt(rate: number, per: number, nper: number, pv: number, fv: number, type: number): number {
  return computePmt(rate, nper, pv, fv, type) - computeIpmt(rate, per, nper, pv, fv, type);
}

/** Present value of an annuity that grows to `fv` after `nper` payments of `pmt`. */
export function computePv(rate: number, nper: number, pmt: number, fv: number, type: number): number {
  if (rate === 0) return -(fv + pmt * nper);
  const growth = Math.pow(1 + rate, nper);
  return (-fv - (pmt * (growth - 1) * (1 + rate * type)) / rate) / growth;
}

/** Number of periods needed to amortise `pv` to `fv` at constant `pmt`. */
export function computeNper(rate: number, pmt: number, pv: number, fv: number, type: number): number {
  if (rate === 0) return -(fv + pv) / pmt;
  const pmtWithType = pmt * (1 + rate * type);
  return Math.log((pmtWithType - fv * rate) / (pmtWithType + pv * rate)) / Math.log(1 + rate);
}

// Newton-Raphson is iterative; a valid annuity / cash-flow series converges well
// inside these bounds. A series with no real solution never does, so exhausting
// the loop means "no answer" — Excel reports #NUM! there, and returning the last
// iterate instead would hand back a divergent value or NaN as if it were a rate.
export const NEWTON_MAX_ITERATIONS = 100;
export const NEWTON_TOLERANCE = 1e-7;

/** Interest rate per period solving the annuity equation, via Newton-Raphson; #VALUE! for a guess
 *  at or below -1 and #NUM! for a rate there, as Excel answers. */
export function computeRate(nper: number, pmt: number, pv: number, fv: number, type: number, guess: number): number | SpreadsheetError {
  if (!(guess > -1)) return VALUE_ERROR;
  let rate = guess;
  for (let i = 0; i < NEWTON_MAX_ITERATIONS; i++) {
    if (Math.abs(rate) < NEWTON_TOLERANCE) rate = NEWTON_TOLERANCE; // avoid division by zero
    const growth = Math.pow(1 + rate, nper);
    const f = pv * growth + pmt * ((growth - 1) / rate) * (1 + rate * type) + fv;
    const df =
      nper * pv * Math.pow(1 + rate, nper - 1) +
      (pmt * (1 + rate * type) * (nper * Math.pow(1 + rate, nper - 1) * rate - (growth - 1))) / (rate * rate) +
      pmt * type * ((growth - 1) / rate);
    const newRate = rate - f / df;
    if (Math.abs(newRate - rate) < NEWTON_TOLERANCE) return Number.isFinite(newRate) && newRate > -1 ? newRate : NUM_ERROR;
    rate = newRate;
  }
  return NUM_ERROR;
}

/** Net present value of `cashflows`, each discounted one period further into the future. */
export function computeNpv(rate: number, cashflows: number[]): number {
  return cashflows.reduce((npv, value, index) => npv + value / Math.pow(1 + rate, index + 1), 0);
}

/** The present value of `values` (element 0 at period 0) discounted at `rate`, with its slope in the
 *  rate; null where it is not finite. */
const discountedSeries =
  (values: number[]): Series =>
  (rate) => {
    const { value, slope } = values.reduce(
      (totals, amount, period) => {
        const factor = Math.pow(1 + rate, period);
        return { value: totals.value + amount / factor, slope: totals.slope - (period * amount) / (factor * (1 + rate)) };
      },
      { value: 0, slope: 0 },
    );
    return Number.isFinite(value) && Number.isFinite(slope) ? { value, slope } : null;
  };

/** The size of the discounted terms the present value adds up. */
const discountedTerms =
  (values: number[]) =>
  (rate: number): number =>
    values.reduce((sum, amount, period) => sum + Math.abs(amount) / Math.pow(1 + rate, period), 0);

/** IRR's residual as Excel's search sees it, in u = -rate / (1 + rate): each value divided by a
 *  factor that is multiplied by 1 / (1 + u) once per period. */
const irrResidual =
  (values: number[]): Residual =>
  (u) => {
    const step = 1 / (1 + u);
    const { sum } = values.reduce(
      (totals, amount, period) => {
        const factor = period === 0 ? 1 : totals.factor * step;
        return { factor, sum: totals.sum + amount / factor };
      },
      { factor: 1, sum: 0 },
    );
    return Number.isFinite(sum) ? sum : null;
  };

const IRR_RESTARTS = [0.1, -1 / 11, 2];

/** Excel's IRR search from the rate `start`, or null when it fails or settles at or below -1. */
function irrSearchFrom(values: number[], start: number): number | null {
  const found = secantSearch(irrResidual(values), start / (-1 - start));
  return found !== null && found.point - found.tolerance > -1 ? 1 / (found.point + 1) - 1 : null;
}

/** Excel's IRR search: from the guess, then restarted from 0.1, -1/11 and 2 (0.1 skipped when the
 *  guess was omitted, as it is 0.1). */
export function irrSearch(values: number[], guess: number, guessGiven: boolean): number | null {
  const restarts = guessGiven ? IRR_RESTARTS : IRR_RESTARTS.slice(1);
  return [guess, ...restarts].reduce<number | null>((found, start) => found ?? irrSearchFrom(values, start), null);
}

/** Internal rate of return of `values` (element 0 at period 0): the root Excel's search finds, else
 *  Newton's from the guess, carried to full precision. #VALUE! for a guess at or below -1; #NUM!
 *  without both a positive and a negative value, or when neither finds a root. */
export function computeIrr(values: number[], guess: number, guessGiven = true): number | SpreadsheetError {
  if (!(guess > -1)) return VALUE_ERROR;
  if (!values.some((value) => value > 0) || !values.some((value) => value < 0)) return NUM_ERROR;
  const series = discountedSeries(values);
  const candidates = [() => irrSearch(values, guess, guessGiven), () => newtonRoot(series, guess)];
  return firstRoot(series, discountedTerms(values), candidates) ?? NUM_ERROR;
}
