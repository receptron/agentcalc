/**
 * The checks Excel makes around the annuity functions (PV, FV, PMT, NPER, IPMT, PPMT) and NPV, apart
 * from their formulas: any type but 0 is 1 (payment at the period's start); IPMT and PPMT's period
 * must lie in [1, nper + 1) and not be a whole number past nper; PMT refuses a rate of -1 or below and no periods with #NUM!; and no
 * answer may be infinite or NaN. A rate of -1 divides by (1 + rate)^n, as PV does when that power
 * underflows to 0, and NPER with no rate and no payment divides by the payment: those are #DIV/0!;
 * anything else without a finite answer (the log of a negative in NPER) is #NUM!.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

const RATE_DIVIDING_BY_ZERO = -1;

/** The type argument as Excel reads it: 0 is the period's end, any other number its start. */
export const paymentTiming = (type: number): number => (type === 0 ? 0 : 1);

/** Whether IPMT / PPMT's period lies in [1, nper + 1), a whole period past nper excluded: Excel
 *  answers period 3.9 of 3, not period 4. Past that no recorded answer says, so it stays refused. */
export const periodInRange = (per: number, nper: number): boolean => per >= 1 && (per <= nper || (per < nper + 1 && !Number.isInteger(per)));

/** Whether Excel refuses PMT's rate and nper outright, even where the formula has a finite value. */
export const paymentRefused = (rate: number, nper: number): boolean => rate <= RATE_DIVIDING_BY_ZERO || nper === 0;

/** Whether PV's discount (1 + rate)^nper is 0, the rate being -1 or the power underflowing. */
export const discountVanishes = (rate: number, nper: number): boolean => rate !== 0 && (1 + rate) ** nper === 0;

/** `value` when it is finite, else the error its cause gives. */
export function annuityAnswer(value: number, rate: number, dividesByZero = false): number | SpreadsheetError {
  if (Number.isFinite(value)) return value;
  return dividesByZero || rate === RATE_DIVIDING_BY_ZERO ? DIV_ZERO_ERROR : NUM_ERROR;
}
