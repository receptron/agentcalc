/**
 * Excel's cancellation snap (cancellationSnap.ts) at a formula's outermost `+`/`-`: `=1E16+1.3-1E16` is 0,
 * `=(1E16+1.3-1E16)` keeps 2. Read from the whole formula with every value written in, so the left
 * operand's value is its arithmetic, calculated as the whole was, with nothing evaluated again. Pure.
 */

import { arithmeticOutcome } from "./arithmeticOrder";
import { cancellationSnapped } from "./cancellationSnap";
import { rootAdditionLeft } from "./rootAddition";

/** `result`, what the arithmetic `expr` answers, or 0 when its outermost `+`/`-` cancels under 8 ulps of its left operand. */
export function snappedAtRoot(expr: string, result: number): number {
  const leftText = rootAdditionLeft(expr);
  const left = leftText === null ? null : arithmeticOutcome(leftText);
  return typeof left === "number" ? cancellationSnapped(left, result) : result;
}
