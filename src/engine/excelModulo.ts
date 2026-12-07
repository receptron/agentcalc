/**
 * Excel's MOD: the exact remainder of the two numbers, signed like the divisor. A subnormal divisor
 * is zero and a subnormal remainder #NUM! (formulon `subnormal_flush_ops`: `MOD(1,EXP(-720))` is
 * #DIV/0!, `MOD(5E-308,3E-308)` #NUM!).
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import { flushedSubnormal, isSubnormal } from "./subnormalFlush";

// Excel's recorded boundary: MOD(1125899999999.5,1) answers and MOD(1125900000000,1) is #NUM!.
export const MOD_QUOTIENT_LIMIT = 1125900000000;

const differInSign = (a: number, b: number): boolean => a < 0 !== b < 0;

/** The remainder of `value` by `divisor`, signed like the divisor. `%` is the exact IEEE remainder,
 *  so only the sign shift rounds. */
function signedRemainder(value: number, divisor: number): number {
  const remainder = value % divisor;
  if (remainder !== 0 && differInSign(remainder, divisor)) return remainder + divisor;
  return remainder + 0;
}

/** MOD(-3, 2) is 1. Dividing by zero or a subnormal is #DIV/0!; a quotient at the limit or past it,
 *  or a subnormal remainder, is #NUM!. */
export function modulo(value: number, divisor: number): number | SpreadsheetError {
  if (flushedSubnormal(divisor) === 0) return DIV_ZERO_ERROR;
  if (Math.abs(value / divisor) >= MOD_QUOTIENT_LIMIT) return NUM_ERROR;
  const remainder = signedRemainder(value, divisor);
  return isSubnormal(remainder) ? NUM_ERROR : remainder;
}
