/**
 * What tells SUBTOTAL and AGGREGATE the places past the sheet of a reference they cut (subtotalRanges.ts), so the
 * cost is bounded by the sheet's cells and the reference's rows.
 */
import type { FunctionContext } from "../registry";
import type { PastSheet } from "../subtotalRanges";

/** `ref`'s places past the sheet as the context tells them, the cell being calculated asked apart; null when it cannot. */
export function pastSheetOf(ref: string, context: FunctionContext): PastSheet | null {
  const places = context.evaluatorContext?.placesPastSheet?.(ref) ?? null;
  const here = context.currentCell;
  return places === null ? null : { ...places, apart: here === undefined ? null : { row: here.row + 1, col: here.col } };
}
