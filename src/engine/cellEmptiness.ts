/**
 * Whether a cell may be empty, told from the sheet as written: nothing is calculated and nothing fails, so a reading
 * that only sketches which cells a call could answer has no effect on the calculation.
 */
import { parseSingleCellRef } from "./formulaRefs";
import type { ResolvedSheetRef } from "./openSheetTypes";

/** Whether the cell a reference names may be empty: as `isCellEmpty` tells it where that calculates nothing, and so where
 *  no table not calculated yet could spill into it; true where one could. A cell on a sheet the workbook lacks is never
 *  empty: reading it fails. */
export const mayBeEmptyReader =
  (resolveSheetData: (ref: string) => ResolvedSheetRef | null, isCellEmpty: (ref: string) => boolean) =>
  (ref: string): boolean => {
    const resolved = resolveSheetData(ref);
    if (!resolved) return false;
    const coord = parseSingleCellRef(resolved.ref);
    return (coord !== null && resolved.sheet.spillsPendingReaching(coord.row, coord.col)) || isCellEmpty(ref);
  };
