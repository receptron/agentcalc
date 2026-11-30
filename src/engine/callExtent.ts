/**
 * Whether `NAME(...)` written across a whole formula is one call. Pure: text in, a yes or no out.
 */

import { maskStringLiterals } from "./expressionText";

/** Whether a `)` outside string literals closes the call before the end of its argument text:
 *  `A1)+SUM(B1` is what `SUM(A1)+SUM(B1)` leaves between its first `(` and last `)`. A `)` inside
 *  a literal (`"a)"`, the `_)` of an accounting format) closes nothing. */
export function closesBeforeEnd(argumentText: string): boolean {
  const depth = { value: 0 };
  return Array.from(maskStringLiterals(argumentText)).some((char) => {
    if (char === "(") depth.value += 1;
    if (char === ")") depth.value -= 1;
    return depth.value < 0;
  });
}
