/**
 * Excel's MOD: the exact remainder of the two numbers, signed like the divisor.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

// Excel's recorded boundary: MOD(1125899999999.5,1) answers and MOD(1125900000000,1) is #NUM!.
export const MOD_QUOTIENT_LIMIT = 1125900000000;

const differInSign = (a: number, b: number): boolean => a < 0 !== b < 0;

/** MOD(-3, 2) is 1. `%` is the exact IEEE remainder, so only the sign shift rounds; dividing by zero
 *  is #DIV/0!, and a quotient at the limit or past it is #NUM!. */
export function modulo(value: number, divisor: number): number | SpreadsheetError {
  if (divisor === 0) return DIV_ZERO_ERROR;
  if (Math.abs(value / divisor) >= MOD_QUOTIENT_LIMIT) return NUM_ERROR;
  const remainder = value % divisor;
  if (remainder !== 0 && differInSign(remainder, divisor)) return remainder + divisor;
  return remainder + 0;
}
