/**
 * Range reads kept for the rest of a calculation. Many formulas read the same range (`SUM(Data!A:A)`
 * on every row); each read visited every cell again, so the work grew with the square of the rows.
 * Once reading a range would calculate nothing, every read of it gives the same cells, so a read is
 * kept and each later one gets a copy, until the read's stamp moves (keptReadStamp.ts). Only a range
 * read a second time is kept: a running total reads a different range on every row (`SUM(B$1:B7)`),
 * and keeping each of those would hold the square of the rows in memory for nothing.
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { OpenSheet } from "./openSheetTypes";
import { keptReadStands, readCalculatesNothing, isSameStamp, type ReadConditions, type ReadStamp } from "./keptReadStamp";

/** A range about to be read: its text, the sheet it lies on, and the cell a spill would have to reach. */
export interface RangeToRead {
  range: string;
  sheet: OpenSheet;
  corner: CellCoordinates;
}

export interface KeptReadSources {
  readsAreTraced: () => boolean;
  undoneProbes: () => number;
  /** The formula cells of the range as written, which are fixed for the calculation. */
  formulaCellsOf: (range: string) => CellCoordinates[];
}

interface KeptRead<T> {
  value: T;
  stamp: ReadStamp;
}

/** Whether the range's formulas are all answered, remembered per range at the stamp they were found answered. */
function answeredFormulas(formulaCellsOf: (range: string) => CellCoordinates[]) {
  const formulaCells = new Map<string, CellCoordinates[]>();
  const answeredAt = new Map<string, ReadStamp>();
  return ({ range, sheet }: RangeToRead, stamp: ReadStamp): boolean => {
    const seen = answeredAt.get(range);
    if (seen && isSameStamp(seen, stamp)) return true;
    if (!formulaCells.has(range)) formulaCells.set(range, formulaCellsOf(range));
    if (!(formulaCells.get(range) ?? []).every(({ row, col }) => sheet.isCalculated(row, col))) return false;
    answeredAt.set(range, stamp);
    return true;
  };
}

/** A keeper per kind of read: `keep(key, copy)` reads through a store of that kind's reads. */
export function keptRangeReads({ readsAreTraced, undoneProbes, formulaCellsOf }: KeptReadSources) {
  const formulasAnswered = answeredFormulas(formulaCellsOf);
  const stampOf = (sheet: OpenSheet): ReadStamp => ({ undone: undoneProbes(), spilled: sheet.spilledCellCount() });
  const conditionsOf = (target: RangeToRead, stamp: ReadStamp): ReadConditions => ({
    traced: readsAreTraced(),
    spillPending: target.sheet.spillsPendingReaching(target.corner.row, target.corner.col),
    formulasAnswered: formulasAnswered(target, stamp),
  });

  /** Reads of one kind, kept by `key`; `copy` gives the caller a value it may change freely. */
  return <T>(copy: (value: T) => T) => {
    const kept = new Map<string, KeptRead<T>>();
    const askedOnce = new Set<string>();
    return (key: string, target: RangeToRead, read: () => T): T => {
      if (!kept.has(key) && !askedOnce.has(key)) {
        askedOnce.add(key);
        return read();
      }
      const stamp = stampOf(target.sheet);
      const conditions = conditionsOf(target, stamp);
      const entry = kept.get(key);
      if (entry && keptReadStands(entry.stamp, stamp, conditions)) return copy(entry.value);
      const value = read();
      if (readCalculatesNothing(conditions)) kept.set(key, { value: copy(value), stamp });
      return value;
    };
  };
}
