/**
 * Excel's multiply and divide hold no subnormal result: one below the smallest normal number is 0
 * (formulon `subnormal_flush`: `SQRT(ABS(EXP(-720)*1))` is 0). Addition, subtraction and EXP keep
 * one, so this is a rule of those two operators, not of a stored value. Pure.
 */

import { SMALLEST_NORMAL } from "./decimalText";

/** `value`, or 0 when it is a subnormal number; NaN and the infinities pass through. */
export const flushedSubnormal = (value: number): number => (Math.abs(value) < SMALLEST_NORMAL ? 0 : value);
