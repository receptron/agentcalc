/**
 * FVSCHEDULE, PDURATION, RRI, ISPMT, DOLLARDE and DOLLARFR as Microsoft's pages define them.
 * Pure: numbers in, a number or the error Excel answers out.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

type Answer = number | SpreadsheetError;

/** FVSCHEDULE: the principal compounded at each rate in turn. */
export const scheduledFutureValue = (principal: number, rates: readonly number[]): number => rates.reduce((value, rate) => value * (1 + rate), principal);

/** PDURATION: the periods an investment at `rate` takes to grow from `pv` to `fv`. */
export function periodsToGrow(rate: number, pv: number, fv: number): Answer {
  if (rate <= 0 || pv <= 0 || fv <= 0) return NUM_ERROR;
  return (Math.log(fv) - Math.log(pv)) / Math.log1p(rate);
}

/** RRI: the rate per period that grows `pv` to `fv` over `nper` periods. */
export function equivalentRate(nper: number, pv: number, fv: number): Answer {
  const ratio = fv / pv;
  if (nper <= 0 || pv === 0 || ratio < 0) return NUM_ERROR;
  return ratio ** (1 / nper) - 1;
}

/** ISPMT: the interest of period `per` of a loan repaid in even principal, as Excel counts it. */
export function interestOfEvenPrincipal(rate: number, per: number, nper: number, pv: number): Answer {
  return nper === 0 ? DIV_ZERO_ERROR : pv * rate * (per / nper - 1);
}

/** The whole-number fraction DOLLARDE and DOLLARFR read, or the error Excel gives for it. */
function wholeFraction(fraction: number): number | SpreadsheetError {
  const whole = Math.trunc(fraction);
  if (fraction < 0) return NUM_ERROR;
  return whole < 1 ? DIV_ZERO_ERROR : whole;
}

/** 10 to the power of CEILING(LOG10(fraction)). Below 2^53 it counts the digits of fraction − 1, so
 *  that 10 and 100 are exact, where LOG10 can land a hair off a whole number. */
function decimalScale(fraction: number): number {
  if (fraction === 1) return 1;
  const digits = Number.isSafeInteger(fraction) ? String(fraction - 1).length : Math.ceil(Math.log10(fraction));
  return 10 ** digits;
}

/** The price with its fractional part rescaled by `scale(fraction)`. */
function rescaled(price: number, fraction: number, scale: (whole: number) => number): Answer {
  const whole = wholeFraction(fraction);
  if (typeof whole !== "number") return whole;
  const dollars = Math.trunc(price);
  return dollars + (price - dollars) * scale(whole);
}

/** DOLLARDE: a price written in fractions (1.02 with 16 is 1 and 2/16) as a decimal. */
export const decimalDollar = (price: number, fraction: number): Answer => rescaled(price, fraction, (whole) => decimalScale(whole) / whole);

/** DOLLARFR: a decimal price written in fractions of `fraction` (1.125 with 16 is 1.02). */
export const fractionalDollar = (price: number, fraction: number): Answer => rescaled(price, fraction, (whole) => whole / decimalScale(whole));
