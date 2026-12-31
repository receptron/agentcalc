// How a referenced cell's row is hidden on its sheet: what SUBTOTAL and AGGREGATE leave out (filteredRows.ts).
// Hidden columns are never left out (Microsoft's SUBTOTAL page).

import { parseSingleCellRef } from "./formulaRefs";
import { isInJoined, joinedSpans, runEndInJoined } from "./rowSpanIndex";
import { splitSheetReference } from "./sheetReference";
import type { RowHiding, RowSpan, SheetData } from "./types";

/** Whether 0-based `row` is in one of `spans`. */
export const isRowHiddenIn = (spans: readonly RowSpan[] | undefined, row: number): boolean =>
  spans?.some(({ first, last }) => first <= row && row <= last) ?? false;

type HidingSpans = Pick<SheetData, "hiddenRows" | "filteredRows">;

/** `spans` joined once per reader (rowSpanIndex.ts): a sheet's spans do not change while it is calculated, but may
 *  between calculations. */
type JoinedOf = (spans: readonly RowSpan[] | undefined) => RowSpan[];

function joinedOnceEach(): JoinedOf {
  const joinedOf = new WeakMap<readonly RowSpan[], RowSpan[]>();
  return (spans) => {
    if (spans === undefined) return [];
    const joined = joinedOf.get(spans) ?? joinedSpans(spans);
    joinedOf.set(spans, joined);
    return joined;
  };
}

/** How `row` is hidden by `spans`; a row the filter hides is filtered, whether or not it is also hidden by hand. */
function hidingOf(spans: HidingSpans | undefined, row: number, joinedOf: JoinedOf): RowHiding {
  if (isInJoined(joinedOf(spans?.filteredRows), row)) return "filtered";
  return isInJoined(joinedOf(spans?.hiddenRows), row) ? "hidden" : "shown";
}

/** The last row of the run of rows hidden as `row` is by `spans`: a filtered row's filter span, else up to where the
 *  filter or the hand hiding next changes. */
function hidingRunEnd(spans: HidingSpans | undefined, row: number, joinedOf: JoinedOf): number {
  const filtered = runEndInJoined(joinedOf(spans?.filteredRows), row);
  if (isInJoined(joinedOf(spans?.filteredRows), row)) return filtered;
  return Math.min(filtered, runEndInJoined(joinedOf(spans?.hiddenRows), row));
}

/** What a formula of `own` asks of the row of the cell a reference names (`B5`, `Data!B5`) and of its sheet's hiding
 *  spans; `sheetNamed` spells a written sheet name as the workbook does. A sheet no one has hides nothing, and `own`
 *  given as its cells alone hides the rows its namesake among `sheets` hides. */
function hidingReader<T>(
  own: SheetData,
  sheets: readonly SheetData[] | undefined,
  sheetNamed: (written: string) => string,
  ask: (spans: HidingSpans | undefined, row: number, joinedOf: JoinedOf) => T,
): (ref: string) => T | null {
  const sheetOf = (written: string): SheetData | undefined => {
    const name = sheetNamed(written);
    return sheets?.find((sheet) => sheet.name === name) ?? (own.name === name ? own : undefined);
  };
  const namesake = sheetOf(own.name);
  const ownSpans: HidingSpans = { hiddenRows: own.hiddenRows ?? namesake?.hiddenRows, filteredRows: own.filteredRows ?? namesake?.filteredRows };
  const joinedOf = joinedOnceEach();
  return (ref) => {
    const qualified = splitSheetReference(ref);
    const coord = parseSingleCellRef(qualified?.ref ?? ref);
    return coord === null ? null : ask(qualified === null ? ownSpans : sheetOf(qualified.sheetName), coord.row, joinedOf);
  };
}

/** How the row of the cell a reference names is hidden on its sheet (see `hidingReader`). */
export function rowHidingReader(own: SheetData, sheets: readonly SheetData[] | undefined, sheetNamed: (written: string) => string): (ref: string) => RowHiding {
  const hiding = hidingReader(own, sheets, sheetNamed, hidingOf);
  return (ref) => hiding(ref) ?? "shown";
}

/** The last row (0-based) of the run of rows hidden as the row of the cell a reference names is, on its sheet (see
 *  `hidingReader`); the row itself for no cell. */
export function rowHidingRunEndReader(
  own: SheetData,
  sheets: readonly SheetData[] | undefined,
  sheetNamed: (written: string) => string,
): (ref: string) => number {
  const runEnd = hidingReader(own, sheets, sheetNamed, hidingRunEnd);
  return (ref) => runEnd(ref) ?? parseSingleCellRef(splitSheetReference(ref)?.ref ?? ref)?.row ?? 0;
}
