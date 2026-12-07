/**
 * A number as the text that stands for it in an expression. A negative number whose size tests as zero
 * (`-2^-1026 < x < 0`) is written `(0-m)`: written `-m`, Excel's unary minus (unaryMinus.ts) would keep the
 * size m and lose the sign, while a subtraction keeps it (`SIGN(0-EXP(-720))` is -1). Pure.
 */

import { testsAsZero } from "./subnormalFlush";

/** `value` written for an expression: as JavaScript writes it, or `(0-m)` for a negative value whose size tests as zero. */
export const numberOperand = (value: number): string => (value < 0 && testsAsZero(-value) ? `(0-${String(-value)})` : String(value));

/** A number or logical value bracketed for an expression, a number written by `numberOperand`. */
export const bracketedOperand = (value: unknown): string => `(${typeof value === "number" ? numberOperand(value) : String(value)})`;
