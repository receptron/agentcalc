/**
 * Whether a cell may be empty, told without calculating a table that could spill into it: a reading that only sketches
 * which cells a call could answer then settles nothing in a branch the call does not take.
 */
import { parseSingleCellRef } from "./formulaRefs";
import { invalidRefError } from "./formulaError";
import { isFormulaSource, isStoredValueSource } from "./rangeReading";
import type { ResolvedSheetRef } from "./openSheetTypes";
import type { SourceCell } from "./types";

interface EmptinessSources {
  resolveSheetData: (ref: string) => ResolvedSheetRef | null;
  sourceSheetOf: (ref: string) => SourceCell[][] | undefined;
  isCellEmpty: (ref: string) => boolean;
}

/** Whether the cell a reference names may be empty: as `isCellEmpty` tells it, failing on a missing sheet alike, except
 *  where a table not calculated yet could spill into it; there true unless it is written filled. */
export const mayBeEmptyReader =
  ({ resolveSheetData, sourceSheetOf, isCellEmpty }: EmptinessSources) =>
  (ref: string): boolean => {
    const resolved = resolveSheetData(ref);
    if (!resolved) throw invalidRefError(ref);
    const coord = parseSingleCellRef(resolved.ref);
    if (coord === null || !resolved.sheet.spillsPendingReaching(coord.row, coord.col)) return isCellEmpty(ref);
    const written: unknown = sourceSheetOf(ref)?.[coord.row]?.[coord.col];
    return !isFormulaSource(written) && !isStoredValueSource(written);
  };
