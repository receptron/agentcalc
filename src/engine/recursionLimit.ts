/** Too many recursive calls are #NUM! in Excel. A call nested this deep is taken as a recursion that does not end, which
 *  bounds its time; one whose evaluation exhausts the stack sooner is caught where it does. */

import { NUM_ERROR } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

export const MAX_RECURSION_DEPTH = 200;

const exhaustsStack = (failure: unknown): boolean => failure instanceof RangeError && /call stack/i.test(failure.message);

/** A guard with its own depth count: `evaluate`'s answer one level deeper, or #NUM! past the limit or when the stack runs out. */
export function recursionLimit(): (evaluate: () => FormulaValue) => FormulaValue {
  const depth = { value: 0 };
  return (evaluate) => {
    if (depth.value >= MAX_RECURSION_DEPTH) return NUM_ERROR;
    depth.value += 1;
    try {
      return evaluate();
    } catch (failure) {
      if (exhaustsStack(failure)) return NUM_ERROR;
      throw failure;
    } finally {
      depth.value -= 1;
    }
  };
}
