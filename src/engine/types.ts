/**
 * Spreadsheet Engine Type Definitions
 */

import type { SpreadsheetError } from "./spreadsheet-errors";
import type { ErrorPosition } from "./errorPositions";
import type { SparklineCell } from "./sparklineCells";
import type { SpillArea } from "./spillAreas";
import type { BlankElement } from "./blankElementClass";
import type { PivotTable } from "./pivotTables";
import type { IterationOutcome } from "./iterativeCalculation";

/** A value as it is STORED in a cell and serialized to the workbook JSON. A
 *  formula error is never stored — it only exists as a computed result. */
export type StoredCellValue = number | string | boolean;

/** A value as the engine COMPUTES it: a stored value, a formula error, or an array's blank element, which
 *  only the readers that ask for one see (blankElement.ts). */
export type CellValue = StoredCellValue | SpreadsheetError | BlankElement;

/** A table a formula answers, rows of cells, spilled from the formula's cell (see cellArray.ts). */
export type CellArray = CellValue[][];

/** What a formula or a function answers: one value, or a table of them. */
export type FormulaValue = CellValue | CellArray;

export interface SpreadsheetCell {
  v: StoredCellValue; // Value or formula (formulas start with "=")
  f?: string; // Format code (e.g., "$#,##0.00")
}

export interface SheetData {
  name: string;
  data: SpreadsheetCell[][];
  /** The pivot tables drawn on the sheet, each placed at its anchor before calculating (pivotAnchors.ts). */
  pivots?: PivotTable[];
  /** The workbook's iterative-calculation setting, when this sheet holds it (iterationSettings.ts). */
  iterativeCalculation?: unknown;
  /** Array formulas entered with Ctrl+Shift+Enter, each the A1 range its top-left cell's answer fills (arrayFormulaRanges.ts). */
  arrayFormulas?: readonly string[];
}

export interface CalculatedSheet {
  name: string;
  data: CellValue[][]; // Calculated values
  formulas: FormulaInfo[]; // Formula metadata
  errors: CalculationError[]; // Any errors encountered
  /** The circular references the calculation met, each loop's cells; only when there is one. */
  circularLoops?: CircularCell[][];
  /** How the circular references were iterated, when iterative calculation is on and the calculation met one. */
  iteration?: IterationOutcome;
  /** The cells whose value is an error, read before display formatting; only on a formatted sheet. */
  errorPositions?: ErrorPosition[];
  /** The cells SPARKLINE draws a chart in; only on a formatted sheet with one. */
  sparklines?: SparklineCell[];
  /** The tables formulas spilled, each with its anchor; only when one spilled. */
  spills?: SpillArea[];
}

/** A cell of a circular reference, on the sheet named. */
export interface CircularCell {
  sheet: string;
  row: number;
  col: number;
}

interface CellRef {
  row: number;
  col: number;
  sheet?: string; // For cross-sheet refs
  absolute?: {
    // For $A$1 style
    row: boolean;
    col: boolean;
  };
}

export interface FormulaInfo {
  cell: CellRef;
  formula: string;
  dependencies: CellRef[];
  result: CellValue;
}

export interface CalculationError {
  cell: CellRef;
  formula: string;
  error: string;
  type: "circular" | "invalid_ref" | "div_zero" | "syntax" | "unknown";
}

/** Per-calculation settings that change how cell CONTENT is read, as opposed
 *  to how the engine runs. Passed down explicitly so the engine stays pure —
 *  no ambient locale, no import-time state. */
export interface CalculateOptions {
  /** Read an ambiguous `A/B/YYYY` date as day-first. Only affects dates whose
   *  two leading numbers are both 12 or under; anything else decides itself.
   *  See engine/date-locale.ts for how a locale maps onto this. */
  preferDDMMYYYY?: boolean;
}

export interface EngineOptions extends CalculateOptions {
  maxIterations?: number; // For circular reference detection
  enableCrossSheetRefs?: boolean; // Default: true
  strictMode?: boolean; // Throw on errors vs. return 0
}
