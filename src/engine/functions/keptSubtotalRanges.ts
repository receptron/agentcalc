/**
 * What tells SUBTOTAL and AGGREGATE the places past the sheet of a reference they cut (subtotalRanges.ts), so the
 * cost is bounded by the sheet's cells and the hidden spans of its rows.
 */
import type { FunctionContext } from "../registry";
import type { PastSheet } from "../subtotalRanges";

/** `ref`'s places past the sheet as the context tells them, the cell being calculated asked apart; null when it cannot. */
export function pastSheetOf(ref: string, context: FunctionContext): PastSheet | null {
  const places = context.evaluatorContext?.placesPastSheet?.(ref) ?? null;
  const runEnd = context.evaluatorContext?.rowHidingRunEnd;
  const here = context.currentCell;
  if (places === null || runEnd === undefined) return null;
  return { ...places, apart: here === undefined ? null : { row: here.row + 1, col: here.col }, hidingRunEnd: (cellRef) => runEnd(cellRef) + 1 };
}
