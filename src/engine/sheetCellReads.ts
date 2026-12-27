/**
 * What a formula reads of one cell through a reference, on its own sheet or another: its value, whether
 * it is empty, and the formula and format it is written with.
 */
import type { CellValue, SheetData, SourceCell, SpreadsheetCell } from "./types";
import type { CellPosition, CellReader, ResolvedSheetRef } from "./openSheetTypes";
import { displayFormatOf, type WrittenCell } from "./cellFormatting";
import { dateDecision } from "./dateDisplay";
import { parseSingleCellRef } from "./formulaRefs";
import { isRecord } from "./guards";
import { isBlankCell } from "./cellEmpty";
import { splitSheetReference } from "./sheetReference";
import { invalidRefError } from "./formulaError";
import { sheetsDateSource } from "./sheetPreparation";
import { isFormulaSource } from "./rangeReading";
import type { SpilledCell } from "./sheetSpills";

/** What the cell reads of one opened sheet read from it. */
interface CellReadSources {
  resolveSheetData: (fullRef: string) => ResolvedSheetRef | null;
  sheetName: string;
  sheetNamed: (written: string) => string;
  data: SpreadsheetCell[][];
  processedAllSheets: SheetData[] | undefined;
  spilledCells: ReadonlyMap<string, SpilledCell>;
  formulaAt: (row: number, col: number) => string | null;
  preferDDMMYYYY: boolean;
}

/** A grid cell a reference names, with its position and its sheet's reader. */
interface LocatedCell {
  cell: unknown;
  position: CellPosition;
  read: CellReader;
}

export const formatCodeAt = (cell: unknown): string => (isRecord(cell) && typeof cell["f"] === "string" ? cell["f"] : "");

/** The cell reads of the opened sheet `sources` describes. */
export function sheetCellReads(sources: CellReadSources) {
  const { resolveSheetData, sheetName, sheetNamed, data, processedAllSheets, spilledCells, formulaAt, preferDDMMYYYY } = sources;

  /** The grid cell a reference names, with its position and its sheet's reader; null outside the grid.
   *  `settles` calculates first every table that could spill into it, so the cell holds what spilled there. */
  const locateCell = (ref: string, settles = true): LocatedCell | null => {
    const resolved = resolveSheetData(ref);
    if (!resolved) throw invalidRefError(ref); // Sheet not found → #REF!
    const { sheetData, ref: cellRef, read, sheet: owner } = resolved;

    // `$` symbols and the A1 shape are parsed by the shared single-cell reader.
    const coord = parseSingleCellRef(cellRef);
    if (!coord) return null;

    const { row, col } = coord;
    if (settles) owner.ensureSpillsReaching(row, col);
    const gridRow = row >= 0 ? sheetData[row] : undefined;
    if (!gridRow || col < 0 || col >= gridRow.length) return null;

    return { cell: gridRow[col], position: { cells: gridRow, row, col }, read };
  };

  // Helper to get cell value by reference (e.g., "B2", "$B$2", or "'Sheet1'!B2")
  const getCellValue = (ref: string): CellValue => {
    const located = locateCell(ref);
    return located ? located.read(located.cell, located.position) : 0;
  };

  /** Whether a reference names a cell that holds nothing — outside the grid included. A formula
   *  cell is never empty, whatever it answers (`=""` and `=" "` included), as in Excel; it is told
   *  by the sheet as written, which no calculation changes, so the answer does not depend on order. */
  const isCellEmpty = (ref: string): boolean => isEmptyAt(ref, locateCell(ref));

  /** Whether a reference may name an empty cell, told without calculating a table that could spill into
   *  it: a table only fills a cell, so this is true wherever isCellEmpty is. */
  const mayBeCellEmpty = (ref: string): boolean => isEmptyAt(ref, locateCell(ref, false));

  /** Whether the located cell `ref` names holds nothing, as isCellEmpty tells it. */
  const isEmptyAt = (ref: string, located: LocatedCell | null): boolean => {
    if (located === null) return true;
    if (isFormulaSource(sourceSheetOf(ref)?.[located.position.row]?.[located.position.col])) return false;
    return isBlankCell(located.cell);
  };

  /** The rows of the sheet a reference names, as written. */
  const sourceSheetOf = (ref: string): SourceCell[][] | undefined => {
    const written = splitSheetReference(ref)?.sheetName;
    const name = written === undefined ? sheetName : sheetNamed(written);
    return name === sheetName ? data : processedAllSheets?.find((other) => other.name === name)?.data;
  };

  /** The formula a referenced cell holds as written, or null for a value, a blank or no cell. */
  const cellFormula = (ref: string): string | null => {
    const located = locateCell(ref);
    if (located === null) return null;
    const source: unknown = sourceSheetOf(ref)?.[located.position.row]?.[located.position.col];
    return isRecord(source) && typeof source["v"] === "string" && isFormulaSource(source) ? source["v"] : null;
  };

  /** The number format a referenced cell is written with, or null for none. */
  const cellFormat = (ref: string): string | null => {
    const located = locateCell(ref);
    if (located === null) return null;
    const source: unknown = sourceSheetOf(ref)?.[located.position.row]?.[located.position.col];
    return isRecord(source) && typeof source["f"] === "string" ? source["f"] : null;
  };

  // Decided from the sheets as written, which calculating does not change, so one serves throughout.
  const showsDateFor = dateDecision(sheetsDateSource([{ name: sheetName, data }, ...(processedAllSheets ?? []).filter((other) => other.name !== sheetName)]));

  /** A referenced cell as written; a cell a table spilled into on this sheet takes its anchor's
   *  formula, and its anchor's format where it has none, as the display pass shows it. */
  const writtenCellAt = (ref: string): WrittenCell | null => {
    const located = locateCell(ref);
    if (located === null) return null;
    const { row, col } = located.position;
    const cell: unknown = sourceSheetOf(ref)?.[row]?.[col];
    const anchor = sourceSheetOf(ref) === data ? spilledCells.get(`${row},${col}`)?.anchor : undefined;
    if (anchor !== undefined) return { format: formatCodeAt(cell) || formatCodeAt(data[anchor.row]?.[anchor.col]), formula: formulaAt(anchor.row, anchor.col) };
    return { format: formatCodeAt(cell), formula: isRecord(cell) && typeof cell["v"] === "string" && isFormulaSource(cell) ? cell["v"] : null };
  };

  /** The format `value` shows in at a referenced cell, as the display pass decides it, or null for none. */
  const shownFormatAt = (ref: string, value: number): string | null => {
    const written = writtenCellAt(ref);
    if (written === null) return null;
    const refSheet = splitSheetReference(ref)?.sheetName;
    const showsDate = written.formula !== null && showsDateFor(written.formula, refSheet === undefined ? sheetName : sheetNamed(refSheet));
    return displayFormatOf(written, value, showsDate, preferDDMMYYYY);
  };

  return { getCellValue, isCellEmpty, mayBeCellEmpty, sourceSheetOf, cellFormula, cellFormat, showsDateFor, writtenCellAt, shownFormatAt };
}
