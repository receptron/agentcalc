// How a referenced cell's row is hidden on its sheet: what SUBTOTAL and AGGREGATE leave out (filteredRows.ts).
// Hidden columns are never left out (Microsoft's SUBTOTAL page).

import { parseSingleCellRef } from "./formulaRefs";
import { isInJoined, joinedSpans } from "./rowSpanIndex";
import { splitSheetReference } from "./sheetReference";
import type { RowHiding, RowSpan, SheetData } from "./types";

/** Whether 0-based `row` is in one of `spans`. */
export const isRowHiddenIn = (spans: readonly RowSpan[] | undefined, row: number): boolean =>
  spans?.some(({ first, last }) => first <= row && row <= last) ?? false;

type HidingSpans = Pick<SheetData, "hiddenRows" | "filteredRows">;

/** Whether `row` is in one of `spans`, joined once per reader (rowSpanIndex.ts): a sheet's spans do not change while
 *  it is calculated, but may between calculations. */
type SpanLookup = (spans: readonly RowSpan[] | undefined, row: number) => boolean;

function joinedLookup(): SpanLookup {
  const joinedOf = new WeakMap<readonly RowSpan[], RowSpan[]>();
  const joinedOnce = (spans: readonly RowSpan[]): RowSpan[] => {
    const joined = joinedOf.get(spans) ?? joinedSpans(spans);
    joinedOf.set(spans, joined);
    return joined;
  };
  return (spans, row) => spans !== undefined && isInJoined(joinedOnce(spans), row);
}

/** How `row` is hidden by `spans`; a row the filter hides is filtered, whether or not it is also hidden by hand. */
function hidingOf(spans: HidingSpans | undefined, row: number, isIn: SpanLookup): RowHiding {
  if (isIn(spans?.filteredRows, row)) return "filtered";
  return isIn(spans?.hiddenRows, row) ? "hidden" : "shown";
}

/** How a formula of `own` tells how the row of the cell a reference names (`B5`, `Data!B5`) is hidden; `sheetNamed`
 *  spells a written sheet name as the workbook does. A sheet no one has hides nothing, and `own` given as its cells
 *  alone hides the rows its namesake among `sheets` hides. */
export function rowHidingReader(own: SheetData, sheets: readonly SheetData[] | undefined, sheetNamed: (written: string) => string): (ref: string) => RowHiding {
  const sheetOf = (written: string): SheetData | undefined => {
    const name = sheetNamed(written);
    return sheets?.find((sheet) => sheet.name === name) ?? (own.name === name ? own : undefined);
  };
  const namesake = sheetOf(own.name);
  const ownSpans: HidingSpans = { hiddenRows: own.hiddenRows ?? namesake?.hiddenRows, filteredRows: own.filteredRows ?? namesake?.filteredRows };
  const isIn = joinedLookup();
  return (ref) => {
    const qualified = splitSheetReference(ref);
    const coord = parseSingleCellRef(qualified?.ref ?? ref);
    if (coord === null) return "shown";
    return hidingOf(qualified === null ? ownSpans : sheetOf(qualified.sheetName), coord.row, isIn);
  };
}
