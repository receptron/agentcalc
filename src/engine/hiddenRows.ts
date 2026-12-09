// How a referenced cell's row is hidden on its sheet: what SUBTOTAL and AGGREGATE leave out (filteredRows.ts).
// Hidden columns are never left out (Microsoft's SUBTOTAL page).

import { parseSingleCellRef } from "./formulaRefs";
import { splitSheetReference } from "./sheetReference";
import type { RowHiding, RowSpan, SheetData } from "./types";

/** Whether 0-based `row` is in one of `spans`. */
export const isRowHiddenIn = (spans: readonly RowSpan[] | undefined, row: number): boolean =>
  spans?.some(({ first, last }) => first <= row && row <= last) ?? false;

type HidingSpans = Pick<SheetData, "hiddenRows" | "filteredRows">;

/** How `row` is hidden by `spans`; a row the filter hides is filtered, whether or not it is also hidden by hand. */
function hidingOf(spans: HidingSpans | undefined, row: number): RowHiding {
  if (isRowHiddenIn(spans?.filteredRows, row)) return "filtered";
  return isRowHiddenIn(spans?.hiddenRows, row) ? "hidden" : "shown";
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
  return (ref) => {
    const qualified = splitSheetReference(ref);
    const coord = parseSingleCellRef(qualified?.ref ?? ref);
    if (coord === null) return "shown";
    return hidingOf(qualified === null ? ownSpans : sheetOf(qualified.sheetName), coord.row);
  };
}
