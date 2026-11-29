/**
 * The checks Excel makes around the annuity functions (PV, FV, PMT, NPER, IPMT, PPMT) and NPV, apart
 * from their formulas: any type but 0 is 1 (payment at the period's start); IPMT and PPMT's period
 * must lie in 1…nper; and no answer may be infinite or NaN. A rate of -1 divides by (1 + rate)^n,
 * NPER with no rate and no payment divides by the payment, and PMT over no periods divides by
 * zero: those are #DIV/0!; anything else without a finite answer (the log of a negative in NPER)
 * is #NUM!.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

const RATE_DIVIDING_BY_ZERO = -1;

/** The type argument as Excel reads it: 0 is the period's end, any other number its start. */
export const paymentTiming = (type: number): number => (type === 0 ? 0 : 1);

/** Whether IPMT / PPMT's period lies in 1…nper. */
export const periodInRange = (per: number, nper: number): boolean => per >= 1 && per <= nper;

/** `value` when it is finite, else the error its cause gives. */
export function annuityAnswer(value: number, rate: number, dividesByZero = false): number | SpreadsheetError {
  if (Number.isFinite(value)) return value;
  return dividesByZero || rate === RATE_DIVIDING_BY_ZERO ? DIV_ZERO_ERROR : NUM_ERROR;
}
