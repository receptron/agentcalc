/**
 * Excel takes an integer power as a loop of multiplies, each flushing a subnormal result to 0
 * (`subnormalFlush.ts`), and a negative one as the reciprocal of the magnitude power: `(2^-530)^2`
 * is 0 and `(1E-160)^-2` is #DIV/0! (formulon's recorded Mac Excel 365 answers). From an exponent
 * magnitude of 2^32-1, and for a non-integer exponent, it keeps a subnormal, except that a negative
 * exponent is again the reciprocal of the magnitude power: one that overflows makes `2^-1060.5` 0
 * (formulon `subnormal_flush_ops`, Mac and Windows alike). The value is Math.pow's, which is closer to
 * the exact power than the loop or the reciprocal; only their zero decisions are taken. Pure.
 */

import { flushedSubnormal } from "./subnormalFlush";
import { DIV_ZERO_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

const LOOP_EXPONENT_LIMIT = 2 ** 32 - 1;

/** Whether Excel takes `base^exponent` by its flushing multiply loop. */
export const takesMultiplyLoop = (exponent: number): boolean => Number.isInteger(exponent) && Math.abs(exponent) < LOOP_EXPONENT_LIMIT;

/** `base^exponent` for a loop exponent: flushed, and #DIV/0! when a negative one's magnitude power flushes to 0. */
export function loopPower(base: number, exponent: number): number | SpreadsheetError {
  if (exponent < 0 && flushedSubnormal(Math.pow(base, -exponent)) === 0) return DIV_ZERO_ERROR;
  return flushedSubnormal(Math.pow(base, exponent));
}

/** `base^exponent` for an exponent outside the loop: 0 when a negative one's magnitude power overflows. */
export function reciprocalPower(base: number, exponent: number): number {
  if (exponent < 0 && Math.abs(Math.pow(base, -exponent)) === Infinity) return 0;
  return Math.pow(base, exponent);
}
