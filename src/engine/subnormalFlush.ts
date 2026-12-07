/**
 * Where Excel reads a subnormal number (below the smallest normal one) specially. Multiply and
 * divide hold no subnormal result: it is 0 (formulon `subnormal_flush`: `SQRT(ABS(EXP(-720)*1))` is
 * 0), while addition, subtraction and EXP keep one. Excel's zero test, behind SIGN, truthiness and
 * number formats, is one-sided: a value from 0 up to below 2^-1026 is zero, every negative value is
 * not (formulon `subnormal_flush_ops`: `SIGN(EXP(-720))` is 0, `SIGN(0-EXP(-720))` -1). Pure.
 */

import { SMALLEST_NORMAL } from "./decimalText";

/** Values from 0 up to below this are zero to Excel's zero test. */
const ZERO_TEST_BELOW = 2 ** -1026;

/** Whether `value` is a subnormal number, of either sign; 0 is not. */
export const isSubnormal = (value: number): boolean => value !== 0 && Math.abs(value) < SMALLEST_NORMAL;

/** `value`, or 0 when it is a subnormal number; NaN and the infinities pass through. */
export const flushedSubnormal = (value: number): number => (Math.abs(value) < SMALLEST_NORMAL ? 0 : value);

/** Whether Excel's zero test reads `value` as zero: `0 <= value < 2^-1026`. NaN is not zero. */
export const testsAsZero = (value: number): boolean => value >= 0 && value < ZERO_TEST_BELOW;

/** SIGN's answer: 0 for a value that tests as zero (-0 included), else 1 or -1; NaN passes through. */
export const zeroTestedSign = (value: number): number => (testsAsZero(value) ? 0 : Math.sign(value));
