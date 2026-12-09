// Whether a referenced cell's row is hidden on its sheet: what SUBTOTAL 101–111 and AGGREGATE's odd
// options leave out. Hidden columns are never left out (Microsoft's SUBTOTAL page).

import { parseSingleCellRef } from "./formulaRefs";
import { splitSheetReference } from "./sheetReference";
import type { RowSpan, SheetData } from "./types";

/** Whether 0-based `row` is in one of `spans`. */
export const isRowHiddenIn = (spans: readonly RowSpan[] | undefined, row: number): boolean =>
  spans?.some(({ first, last }) => first <= row && row <= last) ?? false;

/** How a formula of `own` tells whether the cell a reference names (`B5`, `Data!B5`) is on a hidden
 *  row; `sheetNamed` spells a written sheet name as the workbook does. A sheet no one has hides nothing,
 *  and `own` given as its cells alone hides the rows its namesake among `sheets` hides. */
export function hiddenRowReader(own: SheetData, sheets: readonly SheetData[] | undefined, sheetNamed: (written: string) => string): (ref: string) => boolean {
  const sheetOf = (written: string): SheetData | undefined => {
    const name = sheetNamed(written);
    return sheets?.find((sheet) => sheet.name === name) ?? (own.name === name ? own : undefined);
  };
  const ownRows = own.hiddenRows ?? sheetOf(own.name)?.hiddenRows;
  return (ref) => {
    const qualified = splitSheetReference(ref);
    const coord = parseSingleCellRef(qualified?.ref ?? ref);
    const rows = qualified === null ? ownRows : sheetOf(qualified.sheetName)?.hiddenRows;
    return coord !== null && isRowHiddenIn(rows, coord.row);
  };
}
