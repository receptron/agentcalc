/**
 * A reference SUBTOTAL or AGGREGATE reads, cut around the cells it leaves out (subtotalRanges.ts), its places past the
 * sheet asked once per row, so the cost is bounded by the sheet's cells and the reference's rows.
 */
import type { FunctionContext } from "../registry";
import { rangesWithout } from "../subtotalRanges";

/** `ref` as the ranges of the cells `isSkipped` keeps. */
export const keptRanges = (ref: string, isSkipped: (cellRef: string) => boolean, context: FunctionContext): string[] =>
  rangesWithout(ref, isSkipped, context.evaluatorContext?.blankPastSheet?.(ref) ?? null);
