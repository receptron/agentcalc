/**
 * Whether a range holds only what is written as a value or left blank, told without calculating anything: no cell in it
 * holds a formula, and no formula above and to the left could spill into it, calculated yet or not.
 */
import { areaCells } from "./cellArea";
import { rangeOrCellArea } from "./formulaRefs";
import { isFormulaSource } from "./rangeReading";
import type { ResolvedSheetRef } from "./openSheetTypes";
import type { SourceCell } from "./types";

interface WrittenSources {
  resolveSheetData: (ref: string) => ResolvedSheetRef | null;
  sourceSheetOf: (ref: string) => SourceCell[][] | undefined;
}

/** Whether every cell of `range` is written as a value or blank and no table could ever spill into it; false where
 *  that is unknown (a missing sheet, a range not read as cells). */
export const writtenValuesOnlyReader =
  ({ resolveSheetData, sourceSheetOf }: WrittenSources) =>
  (range: string): boolean => {
    const resolved = resolveSheetData(range);
    const area = resolved ? rangeOrCellArea(resolved.ref) : null;
    const rows = sourceSheetOf(range);
    if (!resolved || !area || !rows || resolved.sheet.spillsMayReach(area.lastRow, area.lastCol)) return false;
    return areaCells(area).every(({ row, col }) => !isFormulaSource(rows[row]?.[col]));
  };
