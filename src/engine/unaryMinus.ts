/**
 * Excel's unary minus: a value its zero test reads as zero (`0 <= x < 2^-1026`, subnormalFlush.ts) comes back
 * unchanged, every other value negated. formulon `subnormal_flush_ops`: `-EXP(-720)*2^600` is positive, while at
 * the threshold `-(2^-1026)*2^600` keeps its minus sign. A negative value, however small, is negated. Pure.
 */

import { testsAsZero } from "./subnormalFlush";

/** `-value` as Excel's unary minus answers it: `value` itself when it tests as zero. */
export const unaryMinus = (value: number): number => (testsAsZero(value) ? value : -value);
