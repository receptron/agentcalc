/**
 * The shapes one calculation passes between the sheets it opens: a cell's position, a sheet opened
 * for reading, and where a reference reads from.
 */
import type { CellValue, SpreadsheetCell } from "./types";
import type { CellCoordinates } from "./cellCoordinates";
import type { ReadArea } from "./spillProbe";
import { type ExtentReach, type SheetExtent } from "./wholeReferences";

// Where a cell sits in the grid of the sheet it belongs to, carrying the row so a formula's result is
// written back without re-indexing.
export interface CellPosition {
  cells: any[];
  row: number;
  col: number;
}

/** Reads one cell of a sheet, calculating it if it is a formula. */
export type CellReader = (cell: unknown, position?: CellPosition) => CellValue;

/** A sheet opened during one calculation: its grid, and the reader that calculates a cell of it on
 *  demand. Another sheet's formula reads it cell by cell rather than calculating it whole, so two
 *  sheets that refer to each other work as long as no CELL depends on itself (#130). */
export interface OpenSheet {
  calculated: (SpreadsheetCell | CellValue)[][];
  read: CellReader;
  /** Calculates first every formula that could spill into the cell, so a read finds what spilled there.
   *  `from` is the top-left of the area read, when more than the cell is read. */
  ensureSpillsReaching: (row: number, col: number, from?: CellCoordinates) => void;
  /** Whether a table not calculated yet could still spill into a cell up to (row, col), so that
   *  `ensureSpillsReaching` there would calculate something. */
  spillsPendingReaching: (row: number, col: number) => boolean;
  /** Whether such a table could spill into a cell up to (row, col) that a read there would calculate, not only note as
   *  read because it is being calculated or waits for cells that are. */
  spillsProbedReaching: (row: number, col: number) => boolean;
  /** Reads each area's top-left cell, from the calculation as it stands, as reading every cell of the area one by one,
   *  until the answer is called; for areas where `spillsProbedReaching` holds for no cell, all read alike. */
  readInPlaceOf: (areas: readonly ReadArea[]) => () => void;
  /** Whether any table, calculated or not, could spill into a cell up to (row, col). */
  spillsMayReach: (row: number, col: number) => boolean;
  /** Whether the formula in a cell is answered, so reading the cell calculates nothing. */
  isCalculated: (row: number, col: number) => boolean;
  /** Calculates the formula in a cell, as the walk over the sheet does. */
  calculateAt: (row: number, col: number) => void;
  /** Whether the cell holds part of a table spilled from another cell. */
  isSpilled: (row: number, col: number) => boolean;
  /** How many cells tables have spilled into so far; it moves only when a table spills or an undo takes one back. */
  spilledCellCount: () => number;
  /** How far the sheet reaches, spilled tables included that could reach `reach`. */
  extent: (reach?: ExtentReach) => SheetExtent;
  /** The area a calculated formula cell answered into: its own cell for one value, the cells its table
   *  spilled into for a table; null for a cell not calculated, or a table that could not spill. */
  answeredArea: (row: number, col: number) => ReadArea | null;
  /** Calculates the tables whose early calculation was undone and are still not calculated; whether there were any. */
  settleDeferredTables: () => boolean;
}

/** The sheets opened so far in one calculation, by name. */
export type OpenSheets = Map<string, OpenSheet>;

// The grid a reference should read from, the sheet-name-stripped ref, and the reader for that sheet.
export interface ResolvedSheetRef {
  sheetData: (SpreadsheetCell | CellValue)[][];
  ref: string;
  read: CellReader;
  sheet: OpenSheet;
}
