/**
 * Reading a range for a formula: its numbers, every cell, every cell with blanks kept, how many
 * cells are filled, and its cells row by row. A range on a sheet that does not exist is #REF!, as a
 * single cell there is.
 */
import { expandRangeOrCell } from "./formulaRefs";
import type { CellValue, SpreadsheetCell, FormulaValue } from "./types";
import { cellsOf, isCellArray } from "./cellArray";
import { isSoleReference } from "./spillCandidate";
import { isRecord } from "./guards";
import { isEmptyCell } from "./cellEmpty";
import { isRangeNumber } from "./numericCoercion";
import { answersTable, type CellCoordinates } from "./registry";
import { invalidRefError } from "./formulaError";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { OpenSheet, ResolvedSheetRef } from "./openSheetTypes";
import type { ValueOnlyRange } from "./registry";
import { exactMatchIndex, isIndexableCell, type ExactMatchIndex } from "./exactMatchIndex";
import { criteriaIndex, type CriteriaIndex } from "./criteriaIndex";

/** How a range is read: only its numbers, or every cell (a blank one as "" with `keepBlanks`). */
export interface RangeReadOptions {
  numericOnly: boolean;
  keepBlanks?: boolean;
}

/** Before a range is read, the spills that could reach any of its cells: those reaching its
 *  bottom-right corner, since a table spills right and down. */
function ensureSpillsCovering(sheet: OpenSheet, coords: readonly CellCoordinates[]): void {
  const corner = coords.reduce((far, { row, col }) => ({ row: Math.max(far.row, row), col: Math.max(far.col, col) }), { row: -1, col: -1 });
  const from = coords.reduce((near, { row, col }) => ({ row: Math.min(near.row, row), col: Math.min(near.col, col) }), corner);
  if (corner.row >= 0) sheet.ensureSpillsReaching(corner.row, corner.col, from);
}

/** Cells read in reading order, put back into the rows they came from. */
function rowsOfCells(coords: readonly CellCoordinates[], values: readonly CellValue[]): CellValue[][] {
  const rows = new Map<number, CellValue[]>();
  coords.forEach(({ row }, index) => {
    const cells = rows.get(row) ?? [];
    cells.push(values[index] ?? "");
    rows.set(row, cells);
  });
  return Array.from(rows.values());
}

export const isFormulaSource = (cell: unknown): boolean => isRecord(cell) && typeof cell["v"] === "string" && cell["v"].startsWith("=");

/** A cell as written that no calculation can change: something other than a formula, and not
 *  blank, so no table can spill into it either. */
export const isStoredValueSource = (cell: unknown): boolean =>
  cell !== undefined && !isEmptyCell(cell) && !isFormulaSource(cell) && !(typeof cell === "string" && cell.startsWith("="));

/** A range read once for `valueOnlyRange`: the far corner a spill would have to reach, and its
 *  cells (undefined until first read, null when they are not all stored texts and numbers). */
interface ValueOnlyEntry {
  corner: CellCoordinates;
  cells: (string | number)[] | null | undefined;
  index?: ExactMatchIndex;
  criteria?: CriteriaIndex;
}

/** What reading a range needs from the sheet being calculated. */
export interface RangeReadingSources {
  resolveSheetData: (fullRef: string) => ResolvedSheetRef | null;
  /** The rows of the sheet a reference names, as written. */
  sourceSheetOf: (ref: string) => SpreadsheetCell[][] | undefined;
  evaluateValue: (formula: string) => FormulaValue;
}

/** The range reads a formula's context offers, over the sheet `sources` describes. */
export function rangeReaders({ resolveSheetData, sourceSheetOf, evaluateValue }: RangeReadingSources) {
  // The cells of a table a call answers where a range is read (`SUM(SORT(A1:A9))`), kept as a
  // range's would be: the numeric read keeps only numbers.
  const calledRangeValues = (call: string, rangeOptions: RangeReadOptions): CellValue[] => {
    const cells = cellsOf(evaluateValue(call));
    return rangeOptions.numericOnly ? cells.filter((value) => value !== "" && isRangeNumber(value)) : cells;
  };

  const collectRangeValues = (range: string, rangeOptions: RangeReadOptions): CellValue[] => {
    if (answersTable(range)) return calledRangeValues(range, rangeOptions);
    const resolved = resolveSheetData(range);
    if (!resolved) throw invalidRefError(range);
    const { sheetData, ref: rangeRef, read, sheet: owner } = resolved;

    const coords = expandRangeOrCell(rangeRef);
    if (!coords) return [];
    ensureSpillsCovering(owner, coords);

    const sourceRows = sourceSheetOf(range);
    const values: CellValue[] = [];
    for (const { row, col } of coords) {
      const gridRow = row >= 0 ? sheetData[row] : undefined;
      // A position past the end of a short row, or below the last row, is a blank cell. Skipping
      // it would shorten a positional read, and every row after it would pair with the wrong one.
      const cell = gridRow && col >= 0 ? gridRow[col] : undefined;
      const rawValue = read(cell, gridRow ? { cells: gridRow, row, col } : undefined);
      // Told by the sheet as written, as isCellEmpty is: a formula cell is never blank (its `=" "`
      // included), whether it was calculated before this read or by it.
      const fromFormula = isFormulaSource(sourceRows?.[row]?.[col]);

      if (rangeOptions.numericOnly) {
        // A blank cell is not a value. Dropping it from the NUMERIC list keeps
        // SUM unchanged (a blank read as 0) while stopping it from inflating
        // AVERAGE's denominator and COUNT's tally (#2358). The raw list keeps
        // every cell so SUMIF/AVERAGEIF's criteria and value ranges stay
        // row-aligned; dropping there would shift indexes and aggregate the
        // wrong rows (Codex review).
        if (!isEmptyCell(cell) && isRangeNumber(rawValue)) {
          values.push(rawValue);
        }
      } else {
        // A calculated error has no `v`, so isEmptyCell would call it blank; it is a value.
        const isBlank = !fromFormula && isEmptyCell(cell) && !isSpreadsheetErrorValue(cell);
        values.push(rangeOptions.keepBlanks && isBlank ? "" : rawValue);
      }
    }
    return values;
  };

  // Helper to get numeric-only range values (legacy behavior)
  const getRangeValues = (range: string): CellValue[] => collectRangeValues(range, { numericOnly: true });

  // Helper to get raw range values including text
  const getRangeValuesRaw = (range: string): CellValue[] => collectRangeValues(range, { numericOnly: false });

  // Every cell, with a blank one as "" — the raw read gives a blank 0, which a
  // criteria or a pairing cannot tell from a stored 0.
  const getRangeValuesKeepingBlanks = (range: string): CellValue[] => collectRangeValues(range, { numericOnly: false, keepBlanks: true });

  // The cells of a range that hold something — a value or a formula, even one answering "" —
  // which is what COUNTA counts. It reads the cells as written: in the calculated grid a
  // formula that answered "" already looks blank.
  // A spilled cell holds a value, so it is filled too.
  const countFilledCells = (range: string): number => {
    const resolved = resolveSheetData(range);
    if (!resolved) throw invalidRefError(range);
    const coords = expandRangeOrCell(resolved.ref);
    if (!coords) return 0;
    const source = sourceSheetOf(range);
    if (!source) return 0;
    ensureSpillsCovering(resolved.sheet, coords);
    return coords.filter(({ row, col }) => {
      const cell = source[row]?.[col];
      return (cell !== undefined && !isEmptyCell(cell)) || resolved.sheet.isSpilled(row, col);
    }).length;
  };

  /** A reference's cells row by row, a blank one as "", or the table a call answers (one value as a
   *  1×1 table). A reference to a sheet that does not exist is #REF!. */
  const getRangeGrid = (range: string): CellValue[][] => {
    if (!isSoleReference(range)) {
      const value = evaluateValue(range);
      return isCellArray(value) ? value : [[value]];
    }
    const resolved = resolveSheetData(range);
    const coords = resolved ? expandRangeOrCell(resolved.ref) : null;
    if (!coords) throw invalidRefError(range);
    return rowsOfCells(coords, collectRangeValues(range, { numericOnly: false, keepBlanks: true }));
  };

  // A range's cells as written are fixed for the calculation, so whether they are all stored values
  // is decided once per reference text. Their values are read once no table could still spill into
  // the range, which is when the scan's own spill check would calculate nothing.
  const valueOnlyEntries = new Map<string, ValueOnlyEntry | null>();

  const valueOnlyEntryOf = (range: string, resolved: ResolvedSheetRef): ValueOnlyEntry | null => {
    const coords = expandRangeOrCell(resolved.ref);
    const sourceRows = sourceSheetOf(range);
    if (!coords || !sourceRows) return null;
    const inGrid = ({ row, col }: CellCoordinates): boolean => col < (resolved.sheetData[row]?.length ?? 0);
    if (!coords.every((coord) => inGrid(coord) && isStoredValueSource(sourceRows[coord.row]?.[coord.col]))) return null;
    const corner = coords.reduce((far, { row, col }) => ({ row: Math.max(far.row, row), col: Math.max(far.col, col) }), { row: -1, col: -1 });
    return { corner, cells: undefined };
  };

  const readStoredCells = (resolved: ResolvedSheetRef): (string | number)[] | null => {
    const values = (expandRangeOrCell(resolved.ref) ?? []).map(({ row, col }) => {
      const gridRow = resolved.sheetData[row];
      return resolved.read(gridRow?.[col], gridRow ? { cells: gridRow, row, col } : undefined);
    });
    return values.every(isIndexableCell) ? values : null;
  };

  const valueOnlyRange = (range: string): ValueOnlyRange | null => {
    if (!isSoleReference(range) || answersTable(range)) return null;
    const resolved = resolveSheetData(range);
    if (!resolved) return null;
    if (!valueOnlyEntries.has(range)) valueOnlyEntries.set(range, valueOnlyEntryOf(range, resolved));
    const entry = valueOnlyEntries.get(range);
    if (!entry || resolved.sheet.spillsPendingReaching(entry.corner.row, entry.corner.col)) return null;
    if (entry.cells === undefined) entry.cells = readStoredCells(resolved);
    const cells = entry.cells;
    if (cells === null) return null;
    return { values: cells, index: () => (entry.index ??= exactMatchIndex(cells)), criteria: () => (entry.criteria ??= criteriaIndex(cells)) };
  };

  return { getRangeValues, getRangeValuesRaw, getRangeValuesKeepingBlanks, countFilledCells, getRangeGrid, valueOnlyRange };
}
