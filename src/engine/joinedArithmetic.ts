/**
 * An `&` operand that is arithmetic joins as the number Excel calculates for it (arithmeticOrder.ts), not as
 * JavaScript runs it: `-EXP(-720)&""` joins a positive value (Excel's unary minus keeps a value that tests as
 * zero), where JavaScript would join `-0`. Pure.
 */

import { arithmeticOutcome } from "./arithmeticOrder";

/** `operand` written as its calculated number when it is arithmetic with a number answer; otherwise unchanged. */
export function joinedArithmetic(operand: string): string {
  const outcome = arithmeticOutcome(operand);
  return typeof outcome === "number" ? `(${String(outcome)})` : operand;
}
